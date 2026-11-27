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

@Injectable()
export class QueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private readonly rabbitmqUrl: string;
  private connection: ChannelModel | null = null;
  private channel: Channel | null = null;
  private consumerTag: string | null = null;

  constructor(
    config: ConfigService<EnvironmentVariables, true>,
    private readonly mediaProcessor: MediaProcessorService,
  ) {
    this.rabbitmqUrl = config.get('RABBITMQ_URL', { infer: true });
  }

  async onModuleInit(): Promise<void> {
    const connection = await connect(this.rabbitmqUrl);
    connection.on('error', (err) => {
      this.logger.error(`Erro na conexão RabbitMQ: ${err.message}`);
    });

    const channel = await connection.createChannel();
    channel.on('error', (err) => {
      this.logger.error(`Erro no canal RabbitMQ: ${err.message}`);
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
    this.logger.log(`Worker RabbitMQ ativo na fila '${MEDIA_PROCESS_QUEUE}' (DLQ: '${MEDIA_PROCESS_DLQ}')`);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.channel && this.consumerTag) {
      await this.channel.cancel(this.consumerTag);
      this.consumerTag = null;
    }
    if (this.channel) {
      await this.channel.close();
      this.channel = null;
    }
    if (this.connection) {
      await this.connection.close();
      this.connection = null;
    }
  }

  publishMediaProcessJob(payload: MediaProcessJobPayload): void {
    if (!this.channel) {
      throw new Error('Canal RabbitMQ não inicializado');
    }

    const serialized = Buffer.from(JSON.stringify(payload), 'utf8');
    this.channel.sendToQueue(MEDIA_PROCESS_QUEUE, serialized, {
      persistent: true,
      contentType: 'application/json',
      headers: { [RETRY_HEADER]: 0 },
    });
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
