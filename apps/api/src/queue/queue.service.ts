import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { connect, type Channel, type ChannelModel, type ConsumeMessage } from 'amqplib';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { MediaProcessorService } from './media-processor.service.js';
import {
  MAX_MEDIA_PROCESS_RETRIES,
  MEDIA_DLX_EXCHANGE,
  MEDIA_PROCESS_DLQ,
  MEDIA_PROCESS_QUEUE,
  type MediaProcessJobPayload,
} from './queue.constants.js';

const RETRY_HEADER = 'x-retry-count';
const MAX_PENDING_JOBS_BUFFER = 250;
const BASE_RECONNECT_DELAY_MS = 2_000;
const MAX_RECONNECT_DELAY_MS = 30_000;

function isValidJobPayload(candidate: unknown): candidate is MediaProcessJobPayload {
  if (!candidate || typeof candidate !== 'object') return false;
  const record = candidate as Record<string, unknown>;
  return (
    typeof record.mediaId === 'string' &&
    record.mediaId.trim() !== '' &&
    typeof record.originalKey === 'string' &&
    record.originalKey.trim() !== ''
  );
}

export function resolveAmqpSocketOptions(url: string): { servername?: string } | undefined {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'amqps:' && parsed.hostname) {
      return { servername: parsed.hostname };
    }
  } catch {
    // URL já validada no bootstrap; fallback seguro.
  }
  return undefined;
}

@Injectable()
export class QueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private readonly rabbitmqUrl: string;
  private connection: ChannelModel | null = null;
  private channel: Channel | null = null;
  private consumerTag: string | null = null;
  private isShuttingDown = false;
  private isConnecting = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly pendingJobs: MediaProcessJobPayload[] = [];

  constructor(
    config: ConfigService<EnvironmentVariables, true>,
    private readonly mediaProcessor: MediaProcessorService,
  ) {
    this.rabbitmqUrl = config.get('RABBITMQ_URL', { infer: true });
  }

  async onModuleInit(): Promise<void> {
    await this.connectSafely();
  }

  async onModuleDestroy(): Promise<void> {
    this.isShuttingDown = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    try {
      if (this.channel && this.consumerTag) {
        await this.channel.cancel(this.consumerTag);
        this.consumerTag = null;
      }
      if (this.channel) {
        await this.channel.close();
      }
      if (this.connection) {
        await this.connection.close();
      }
    } catch (error) {
      this.logger.warn(`Aviso ao encerrar conexão RabbitMQ: ${String(error)}`);
    } finally {
      this.channel = null;
      this.connection = null;
      this.consumerTag = null;
    }
  }

  publishMediaProcessJob(payload: MediaProcessJobPayload): void {
    if (!this.channel) {
      this.enqueuePendingJob(payload);
      this.scheduleReconnect();
      return;
    }

    const serialized = Buffer.from(JSON.stringify(payload), 'utf8');
    try {
      const accepted = this.channel.sendToQueue(MEDIA_PROCESS_QUEUE, serialized, {
        persistent: true,
        contentType: 'application/json',
        headers: { [RETRY_HEADER]: 0 },
      });
      if (accepted === false) {
        this.logger.warn(`Buffer de escrita do canal RabbitMQ cheio ao publicar media ${payload.mediaId}.`);
      }
    } catch (error) {
      this.logger.warn(
        `Falha ao publicar job de media ${payload.mediaId} no RabbitMQ (${String(error)}); armazenando para reenvio após reconexão.`,
      );
      this.enqueuePendingJob(payload);
      this.scheduleReconnect();
    }
  }

  private enqueuePendingJob(payload: MediaProcessJobPayload): void {
    if (this.pendingJobs.length >= MAX_PENDING_JOBS_BUFFER) {
      this.pendingJobs.shift();
    }
    this.pendingJobs.push(payload);
  }

  private flushPendingJobs(): void {
    if (!this.channel || this.pendingJobs.length === 0) return;

    const jobsToFlush = this.pendingJobs.splice(0, this.pendingJobs.length);
    for (const job of jobsToFlush) {
      this.publishMediaProcessJob(job);
    }
  }

  private scheduleReconnect(): void {
    if (this.isShuttingDown || this.isConnecting || this.reconnectTimer !== null) return;

    const delayMs = Math.min(
      MAX_RECONNECT_DELAY_MS,
      BASE_RECONNECT_DELAY_MS * 2 ** Math.min(this.reconnectAttempts, 4),
    );
    this.reconnectAttempts += 1;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connectSafely();
    }, delayMs);
  }

  private async connectSafely(): Promise<void> {
    if (this.isShuttingDown || this.isConnecting) return;
    this.isConnecting = true;

    try {
      const socketOptions = resolveAmqpSocketOptions(this.rabbitmqUrl);
      const connection = socketOptions
        ? await connect(this.rabbitmqUrl, socketOptions)
        : await connect(this.rabbitmqUrl);

      connection.on('error', (err) => {
        if (!this.isShuttingDown) {
          this.logger.error(`Erro na conexão RabbitMQ: ${err.message}`);
        }
      });

      connection.on('close', () => {
        this.channel = null;
        this.connection = null;
        this.consumerTag = null;
        if (!this.isShuttingDown) {
          this.logger.warn('Conexão RabbitMQ encerrada pelo broker; agendando reconexão automática...');
          this.scheduleReconnect();
        }
      });

      const channel = await connection.createChannel();
      channel.on('error', (err) => {
        if (!this.isShuttingDown) {
          this.logger.error(`Erro no canal RabbitMQ: ${err.message}`);
        }
      });

      channel.on('close', () => {
        this.channel = null;
        this.consumerTag = null;
        if (!this.isShuttingDown && this.connection) {
          this.logger.warn('Canal RabbitMQ fechado; recriando conexão em segundo plano...');
          void connection.close().catch(() => undefined);
        }
      });

      await channel.assertExchange(MEDIA_DLX_EXCHANGE, 'direct', { durable: true });
      await channel.assertQueue(MEDIA_PROCESS_DLQ, { durable: true });
      await channel.bindQueue(MEDIA_PROCESS_DLQ, MEDIA_DLX_EXCHANGE, MEDIA_PROCESS_DLQ);

      await channel.assertQueue(MEDIA_PROCESS_QUEUE, {
        durable: true,
        arguments: {
          'x-dead-letter-exchange': MEDIA_DLX_EXCHANGE,
          'x-dead-letter-routing-key': MEDIA_PROCESS_DLQ,
        },
      });

      await channel.prefetch(2);
      const consumed = await channel.consume(
        MEDIA_PROCESS_QUEUE,
        (message) => {
          void this.handleMessage(message);
        },
        { noAck: false },
      );

      this.connection = connection;
      this.channel = channel;
      this.consumerTag = consumed.consumerTag;
      this.reconnectAttempts = 0;
      this.logger.log(`Worker RabbitMQ ativo na fila '${MEDIA_PROCESS_QUEUE}' (DLQ: '${MEDIA_PROCESS_DLQ}')`);

      this.flushPendingJobs();
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Não foi possível conectar ao RabbitMQ (${msg}). A API HTTP permanece online; nova tentativa agendada.`,
      );
      this.scheduleReconnect();
    } finally {
      this.isConnecting = false;
    }
  }

  private async handleMessage(message: ConsumeMessage | null): Promise<void> {
    if (!message || !this.channel) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(message.content.toString('utf8'));
    } catch (error) {
      this.logger.error(`Payload JSON inválido em '${MEDIA_PROCESS_QUEUE}'; enviando para DLQ: ${String(error)}`);
      this.channel.nack(message, false, false);
      return;
    }

    if (!isValidJobPayload(parsed)) {
      this.logger.error(`Payload malformado em '${MEDIA_PROCESS_QUEUE}'; enviando para DLQ.`);
      this.channel.nack(message, false, false);
      return;
    }

    const rawRetry = message.properties.headers?.[RETRY_HEADER];
    const retryCount = typeof rawRetry === 'number' && Number.isInteger(rawRetry) && rawRetry >= 0 ? rawRetry : 0;

    try {
      await this.mediaProcessor.processMediaJob(parsed);
      this.channel.ack(message);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (retryCount < MAX_MEDIA_PROCESS_RETRIES) {
        this.logger.warn(
          `Falha ao processar media ${parsed.mediaId} (tentativa ${retryCount + 1}/${MAX_MEDIA_PROCESS_RETRIES + 1}): ${errorMessage}. Reenfileirando...`,
        );
        this.channel.sendToQueue(MEDIA_PROCESS_QUEUE, message.content, {
          persistent: true,
          contentType: 'application/json',
          headers: {
            ...message.properties.headers,
            [RETRY_HEADER]: retryCount + 1,
          },
        });
        this.channel.ack(message);
        return;
      }

      this.logger.error(
        `Falha definitiva ao processar media ${parsed.mediaId} após ${MAX_MEDIA_PROCESS_RETRIES + 1} tentativas: ${errorMessage}. Enviando para '${MEDIA_PROCESS_DLQ}'.`,
      );
      await this.mediaProcessor.markMediaFailed(parsed.mediaId);
      this.channel.nack(message, false, false);
    }
  }
}
