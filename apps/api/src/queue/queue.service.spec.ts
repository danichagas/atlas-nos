import type { ConfigService } from '@nestjs/config';
import type { Channel, ConsumeMessage } from 'amqplib';
import type { EnvironmentVariables } from '../config/env.validation.js';
import type { MediaProcessorService } from './media-processor.service.js';
import { MAX_MEDIA_PROCESS_RETRIES, MEDIA_PROCESS_QUEUE } from './queue.constants.js';
import { QueueService, resolveAmqpSocketOptions } from './queue.service.js';

describe('QueueService retry & DLQ handling', () => {
  const config = {
    get: () => 'amqp://atlas:atlas@localhost:5672',
  } as unknown as ConfigService<EnvironmentVariables, true>;

  function makeMessage(body: string, retryCount?: number): ConsumeMessage {
    return {
      content: Buffer.from(body, 'utf8'),
      fields: {} as ConsumeMessage['fields'],
      properties: {
        headers: retryCount !== undefined ? { 'x-retry-count': retryCount } : {},
      } as ConsumeMessage['properties'],
    };
  }

  it('reenfileira com x-retry-count incrementado quando falha antes do limite', async () => {
    const processor = {
      processMediaJob: vi.fn().mockRejectedValue(new Error('Falha transitória S3')),
      markMediaFailed: vi.fn(),
    } as unknown as MediaProcessorService;

    const service = new QueueService(config, processor);
    const channelMock = {
      sendToQueue: vi.fn(),
      ack: vi.fn(),
      nack: vi.fn(),
    } as unknown as Channel;

    (service as unknown as { channel: Channel }).channel = channelMock;

    const msg = makeMessage(JSON.stringify({ mediaId: 'm1', originalKey: 'originals/a/b.jpg' }), 0);
    await (service as unknown as { handleMessage: (m: ConsumeMessage) => Promise<void> }).handleMessage(msg);

    expect(channelMock.sendToQueue).toHaveBeenCalledWith(
      MEDIA_PROCESS_QUEUE,
      msg.content,
      expect.objectContaining({
        headers: expect.objectContaining({ 'x-retry-count': 1 }),
      }),
    );
    expect(channelMock.ack).toHaveBeenCalledWith(msg);
    expect(channelMock.nack).not.toHaveBeenCalled();
  });

  it('marca FAILED e envia para DLQ (nack sem requeue) ao esgotar tentativas', async () => {
    const markMediaFailed = vi.fn().mockResolvedValue(undefined);
    const processor = {
      processMediaJob: vi.fn().mockRejectedValue(new Error('Imagem corrompida')),
      markMediaFailed,
    } as unknown as MediaProcessorService;

    const service = new QueueService(config, processor);
    const channelMock = {
      sendToQueue: vi.fn(),
      ack: vi.fn(),
      nack: vi.fn(),
    } as unknown as Channel;

    (service as unknown as { channel: Channel }).channel = channelMock;

    const msg = makeMessage(
      JSON.stringify({ mediaId: 'm1', originalKey: 'originals/a/b.jpg' }),
      MAX_MEDIA_PROCESS_RETRIES,
    );
    await (service as unknown as { handleMessage: (m: ConsumeMessage) => Promise<void> }).handleMessage(msg);

    expect(markMediaFailed).toHaveBeenCalledWith('m1');
    expect(channelMock.nack).toHaveBeenCalledWith(msg, false, false);
    expect(channelMock.sendToQueue).not.toHaveBeenCalled();
  });

  it('configura TLS SNI para amqps:// (CloudAMQP) e enfileira em memória sem derrubar HTTP quando canal reconecta', async () => {
    expect(resolveAmqpSocketOptions('amqp://atlas:atlas@localhost:5672')).toBeUndefined();
    expect(resolveAmqpSocketOptions('amqps://user:pass@toucan.rmq.cloudamqp.com/vhost')).toEqual({
      servername: 'toucan.rmq.cloudamqp.com',
    });

    const service = new QueueService(config, {} as MediaProcessorService);
    expect(() =>
      service.publishMediaProcessJob({
        mediaId: 'm-offline',
        originalKey: 'originals/a/b.jpg',
      }),
    ).not.toThrow();

    await service.onModuleDestroy();
  });
});
