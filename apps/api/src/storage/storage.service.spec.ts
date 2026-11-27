import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { StorageService } from './storage.service.js';

function makeConfig(): ConfigService<EnvironmentVariables, true> {
  const values: Record<string, unknown> = {
    S3_ENDPOINT: 'http://localhost:9000',
    S3_REGION: 'us-east-1',
    S3_ACCESS_KEY: 'atlasminio',
    S3_SECRET_KEY: 'atlasminio123',
    S3_BUCKET: 'atlas-media',
    S3_FORCE_PATH_STYLE: true,
    S3_PUBLIC_PREFIX: 'thumbnails',
    S3_PUBLIC_URL: 'http://localhost:9000/atlas-media',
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
});
