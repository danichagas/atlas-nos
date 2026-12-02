import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { StorageService } from './storage.service.js';

function makeConfig(overrides: Record<string, unknown> = {}): ConfigService<EnvironmentVariables, true> {
  const values: Record<string, unknown> = {
    S3_ENDPOINT: 'http://localhost:9000',
    S3_REGION: 'us-east-1',
    S3_ACCESS_KEY: 'atlasminio',
    S3_SECRET_KEY: 'atlasminio123',
    S3_BUCKET: 'atlas-media',
    S3_FORCE_PATH_STYLE: true,
    S3_PUBLIC_PREFIX: 'thumbnails',
    S3_PUBLIC_URL: 'http://localhost:9000/atlas-media',
    ...overrides,
  };
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService<EnvironmentVariables, true>;
}

describe('StorageService', () => {
  const coupleId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const otherCoupleId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  it('gera Presigned PUT URL válida por 5 minutos com chave originals/{coupleId}/{uuid}.{ext}', async () => {
    const service = new StorageService(makeConfig());
    const result = await service.createPresignedUploadUrl(coupleId, {
      filename: 'minha-foto.png',
      mimeType: 'image/png',
    });

    expect(result.expiresIn).toBe(300);
    expect(result.fileKey).toMatch(new RegExp(`^originals/${coupleId}/[0-9a-f-]{36}\\.png$`));
    expect(result.uploadUrl).toContain('http://localhost:9000/atlas-media/originals/');
    expect(result.uploadUrl).toContain('X-Amz-Expires=300');
    expect(result.uploadUrl).not.toContain('x-amz-checksum');
    expect(result.uploadUrl).not.toContain('x-amz-sdk-checksum-algorithm');
    service.onModuleDestroy();
  });

  it('gera Presigned GET URL temporária para leitura segura de mídia original', async () => {
    const service = new StorageService(makeConfig());
    const key = `originals/${coupleId}/11111111-1111-4111-8111-111111111111.jpg`;
    const url = await service.createPresignedDownloadUrl(key, 600);

    expect(url).toContain(`http://localhost:9000/atlas-media/${key}`);
    expect(url).toContain('X-Amz-Expires=600');
    service.onModuleDestroy();
  });

  it('rejeita fileKey de outro casal com 403 e formato inválido com 400', () => {
    const service = new StorageService(makeConfig());
    const foreignKey = `originals/${otherCoupleId}/11111111-1111-4111-8111-111111111111.webp`;

    expect(() => service.parseAndAssertCoupleOriginalKey(coupleId, foreignKey)).toThrow(ForbiddenException);
    expect(() => service.parseAndAssertCoupleOriginalKey(coupleId, '../hack.exe')).toThrow(BadRequestException);
    service.onModuleDestroy();
  });

  it('rejeita solicitação de Presigned URL quando fileSize excede o limite permitido', async () => {
    const service = new StorageService(makeConfig());

    await expect(
      service.createPresignedUploadUrl(coupleId, {
        filename: 'enorme.jpg',
        mimeType: 'image/jpeg',
        fileSize: 11 * 1024 * 1024,
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.createAvatarPresignedUploadUrl('11111111-1111-4111-8111-111111111111', {
        filename: 'avatar-enorme.png',
        mimeType: 'image/png',
        fileSize: 6 * 1024 * 1024,
      }),
    ).rejects.toThrow(BadRequestException);

    service.onModuleDestroy();
  });

  it('aborta leitura S3 em getObjectBuffer quando ContentLength ou stream ultrapassa maxBytes', async () => {
    const service = new StorageService(makeConfig());
    const destroyMock = vi.fn();

    vi.spyOn((service as unknown as { s3: { send: () => Promise<unknown> } }).s3, 'send')
      .mockResolvedValueOnce({
        ContentLength: 2048,
        Body: { destroy: destroyMock },
      })
      .mockResolvedValueOnce({
        Body: {
          destroy: destroyMock,
          async *[Symbol.asyncIterator]() {
            yield Buffer.alloc(600);
            yield Buffer.alloc(600);
          },
        },
      });

    await expect(service.getObjectBuffer(`originals/${coupleId}/a.jpg`, 1024)).rejects.toThrow(BadRequestException);
    await expect(service.getObjectBuffer(`originals/${coupleId}/b.jpg`, 1024)).rejects.toThrow(BadRequestException);
    expect(destroyMock).toHaveBeenCalledTimes(2);

    service.onModuleDestroy();
  });

  it('gera Presigned GET URL temporária para thumbnailKey quando S3_PUBLIC_URL não está definida (bucket privado)', async () => {
    const privateBucketService = new StorageService(
      makeConfig({
        S3_ENDPOINT: 'https://account.r2.cloudflarestorage.com',
        S3_FORCE_PATH_STYLE: false,
        S3_PUBLIC_URL: null,
      }),
    );

    const thumbKey = `thumbnails/${coupleId}/33333333-3333-4333-8333-333333333333.webp`;
    const resolved = await privateBucketService.resolveThumbnailUrl(thumbKey);

    expect(resolved).toContain(thumbKey);
    expect(resolved).toContain('X-Amz-Signature=');
    expect(resolved).toContain('X-Amz-Expires=900');

    privateBucketService.onModuleDestroy();
  });

  it('remove objetos em lote via deleteObjectsQuietly deduplicando chaves e tratando falhas sem lançar erro', async () => {
    const service = new StorageService(makeConfig());
    const sendSpy = vi
      .spyOn((service as unknown as { s3: { send: (cmd: unknown) => Promise<unknown> } }).s3, 'send')
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error('Batch not supported'))
      .mockResolvedValue({});

    await expect(
      service.deleteObjectsQuietly(['originals/a.jpg', 'originals/a.jpg', 'thumbnails/a.webp']),
    ).resolves.toBeUndefined();
    expect(sendSpy).toHaveBeenCalledTimes(1);

    await expect(service.deleteObjectsQuietly(['originals/b.jpg'])).resolves.toBeUndefined();
    expect(sendSpy).toHaveBeenCalledTimes(3);

    service.onModuleDestroy();
  });
});
