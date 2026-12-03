import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { EnvironmentVariables } from '../config/env.validation.js';
import type { CreatePresignedUrlDto, PresignedUrlResponseDto } from './dto/presigned-url.dto.js';
import {
  type AllowedMediaMimeType,
  MAX_AVATAR_FILE_BYTES,
  MAX_MEDIA_FILE_BYTES,
  PRESIGNED_GET_TTL_SECONDS,
  PRESIGNED_PUT_TTL_SECONDS,
} from './storage.constants.js';

const ORIGINAL_KEY_PATTERN =
  /^originals\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(jpg|jpeg|png|webp)$/i;

const AVATAR_ORIGINAL_KEY_PATTERN =
  /^originals\/avatars\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(jpg|jpeg|png|webp)$/i;

export function resolveSafeExtension(filename: string, mimeType: AllowedMediaMimeType): string {
  switch (mimeType) {
    case 'image/jpeg':
      return filename.toLowerCase().endsWith('.jpeg') ? 'jpeg' : 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
  }
}

@Injectable()
export class StorageService implements OnModuleDestroy {
  private readonly logger = new Logger(StorageService.name);
  private readonly s3: S3Client;
  private readonly bucket: string;
  private readonly publicPrefix: string;
  private readonly publicBaseUrl: string | null;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.bucket = config.get('S3_BUCKET', { infer: true });
    this.publicPrefix = config.get('S3_PUBLIC_PREFIX', { infer: true }).replace(/^\/+|\/+$/g, '');
    const configuredPublicUrl = config.get('S3_PUBLIC_URL', { infer: true });
    this.publicBaseUrl = configuredPublicUrl ? configuredPublicUrl.replace(/\/+$/, '') : null;

    this.s3 = new S3Client({
      endpoint: config.get('S3_ENDPOINT', { infer: true }),
      region: config.get('S3_REGION', { infer: true }),
      forcePathStyle: config.get('S3_FORCE_PATH_STYLE', { infer: true }),
      credentials: {
        accessKeyId: config.get('S3_ACCESS_KEY', { infer: true }),
        secretAccessKey: config.get('S3_SECRET_KEY', { infer: true }),
      },
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  onModuleDestroy(): void {
    this.s3.destroy();
  }

  async createPresignedUploadUrl(coupleId: string, dto: CreatePresignedUrlDto): Promise<PresignedUrlResponseDto> {
    if (dto.fileSize !== undefined && dto.fileSize > MAX_MEDIA_FILE_BYTES) {
      throw new BadRequestException('O arquivo excede o tamanho máximo permitido de 10 MB');
    }

    const ext = resolveSafeExtension(dto.filename, dto.mimeType);
    const fileKey = `originals/${coupleId}/${randomUUID()}.${ext}`;

    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: fileKey,
      ContentType: dto.mimeType,
    });

    const uploadUrl = await getSignedUrl(this.s3, command, {
      expiresIn: PRESIGNED_PUT_TTL_SECONDS,
    });

    return {
      uploadUrl,
      fileKey,
      expiresIn: PRESIGNED_PUT_TTL_SECONDS,
    };
  }

  async createAvatarPresignedUploadUrl(userId: string, dto: CreatePresignedUrlDto): Promise<PresignedUrlResponseDto> {
    if (dto.fileSize !== undefined && dto.fileSize > MAX_AVATAR_FILE_BYTES) {
      throw new BadRequestException('A foto de perfil excede o tamanho máximo permitido de 5 MB');
    }

    const ext = resolveSafeExtension(dto.filename, dto.mimeType);
    const fileKey = `originals/avatars/${userId}/${randomUUID()}.${ext}`;

    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: fileKey,
      ContentType: dto.mimeType,
    });

    const uploadUrl = await getSignedUrl(this.s3, command, {
      expiresIn: PRESIGNED_PUT_TTL_SECONDS,
    });

    return {
      uploadUrl,
      fileKey,
      expiresIn: PRESIGNED_PUT_TTL_SECONDS,
    };
  }

  /**
   * Gera uma Presigned GET URL temporária para leitura segura de mídias originais privadas.
   */
  async createPresignedDownloadUrl(fileKey: string, expiresInSeconds = PRESIGNED_GET_TTL_SECONDS): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: fileKey,
    });

    return getSignedUrl(this.s3, command, { expiresIn: expiresInSeconds });
  }

  getPublicThumbnailUrl(thumbnailKey: string): string {
    const normalized = thumbnailKey.replace(/^\/+/, '');
    if (!this.publicBaseUrl) {
      return `s3://${normalized}`;
    }
    return `${this.publicBaseUrl}/${normalized}`;
  }

  /**
   * Retorna a URL pública quando `S3_PUBLIC_URL` está configurada; caso contrário,
   * gera uma Presigned GET URL temporária (suportando buckets 100% privados em produção).
   */
  async resolveThumbnailUrl(thumbnailKey: string): Promise<string> {
    const normalized = thumbnailKey.replace(/^\/+/, '');
    if (this.publicBaseUrl) {
      return `${this.publicBaseUrl}/${normalized}`;
    }
    return this.createPresignedDownloadUrl(normalized);
  }

  async resolveStoredAvatarUrl(avatarUrl: string | null | undefined): Promise<string | null> {
    if (!avatarUrl) return null;
    const trimmed = avatarUrl.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('s3://')) {
      const key = trimmed.slice('s3://'.length).replace(/^\/+/, '');
      return key ? this.resolveThumbnailUrl(key) : null;
    }
    if (!/^https?:\/\//i.test(trimmed)) {
      const key = trimmed.replace(/^\/+/, '');
      return key ? this.resolveThumbnailUrl(key) : null;
    }
    return trimmed;
  }

  buildThumbnailKey(coupleId: string, fileUuid = randomUUID()): string {
    return `${this.publicPrefix}/${coupleId}/${fileUuid}.webp`;
  }

  buildAvatarThumbnailKey(userId: string, fileUuid = randomUUID()): string {
    return `${this.publicPrefix}/avatars/${userId}/${fileUuid}.webp`;
  }

  extractManagedPublicKey(publicUrl: string | null | undefined): string | null {
    if (!publicUrl) return null;
    if (publicUrl.startsWith('s3://')) {
      const key = publicUrl.slice('s3://'.length).trim().replace(/^\/+/, '');
      return key || null;
    }
    if (!this.publicBaseUrl) return null;
    const prefix = `${this.publicBaseUrl}/`;
    if (!publicUrl.startsWith(prefix)) return null;
    const key = publicUrl.slice(prefix.length).trim();
    return key || null;
  }

  /**
   * Valida formato da chave `originals/{coupleId}/{uuid}.{ext}` e garante isolamento multi-tenant.
   */
  parseAndAssertCoupleOriginalKey(coupleId: string, fileKey: string): { coupleId: string; fileUuid: string } {
    const match = ORIGINAL_KEY_PATTERN.exec(fileKey.trim());
    if (!match) {
      throw new BadRequestException(
        'fileKey inválido: deve seguir o padrão originals/{coupleId}/{uuid}.{jpg|jpeg|png|webp}',
      );
    }

    const keyCoupleId = match[1]!;
    const fileUuid = match[2]!;
    if (keyCoupleId.toLowerCase() !== coupleId.toLowerCase()) {
      throw new ForbiddenException('Acesso negado: a mídia informada pertence a outro casal');
    }

    return { coupleId: keyCoupleId, fileUuid };
  }

  parseAndAssertUserAvatarKey(userId: string, fileKey: string): { userId: string; fileUuid: string } {
    const match = AVATAR_ORIGINAL_KEY_PATTERN.exec(fileKey.trim());
    if (!match) {
      throw new BadRequestException(
        'fileKey de avatar inválido: deve seguir originals/avatars/{userId}/{uuid}.{jpg|jpeg|png|webp}',
      );
    }

    const keyUserId = match[1]!;
    const fileUuid = match[2]!;
    if (keyUserId.toLowerCase() !== userId.toLowerCase()) {
      throw new ForbiddenException('Acesso negado: o arquivo de avatar pertence a outro usuário');
    }

    return { userId: keyUserId, fileUuid };
  }

  extractCoupleFromOriginalKey(originalKey: string): { coupleId: string; fileUuid: string } {
    const match = ORIGINAL_KEY_PATTERN.exec(originalKey.trim());
    if (!match) {
      throw new BadRequestException(`originalKey fora do padrão esperado: ${originalKey}`);
    }
    return { coupleId: match[1]!, fileUuid: match[2]! };
  }

  async getObjectBuffer(fileKey: string, maxBytes = MAX_MEDIA_FILE_BYTES): Promise<Buffer> {
    const response = await this.s3.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: fileKey,
      }),
    );

    if (!response.Body) {
      throw new InternalServerErrorException(`Objeto vazio retornado do S3 para chave ${fileKey}`);
    }

    const maxMbLabel = `${Math.round((maxBytes / (1024 * 1024)) * 10) / 10} MB`;
    if (typeof response.ContentLength === 'number' && response.ContentLength > maxBytes) {
      this.destroyBodyStream(response.Body);
      throw new BadRequestException(`Arquivo enviado excede o tamanho máximo permitido (${maxMbLabel})`);
    }

    const bodyCandidate = response.Body as unknown as {
      [Symbol.asyncIterator]?: () => AsyncIterator<Uint8Array | Buffer>;
      transformToByteArray?: () => Promise<Uint8Array>;
    };

    if (typeof bodyCandidate[Symbol.asyncIterator] === 'function') {
      const chunks: Buffer[] = [];
      let totalBytes = 0;

      for await (const chunk of bodyCandidate as AsyncIterable<Uint8Array | Buffer>) {
        const bufferChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += bufferChunk.byteLength;
        if (totalBytes > maxBytes) {
          this.destroyBodyStream(response.Body);
          throw new BadRequestException(`Arquivo enviado excede o tamanho máximo permitido (${maxMbLabel})`);
        }
        chunks.push(bufferChunk);
      }

      if (totalBytes === 0) {
        throw new BadRequestException('O arquivo enviado está vazio');
      }
      return Buffer.concat(chunks, totalBytes);
    }

    const bytes = await response.Body.transformToByteArray();
    if (bytes.byteLength === 0) {
      throw new BadRequestException('O arquivo enviado está vazio');
    }
    if (bytes.byteLength > maxBytes) {
      throw new BadRequestException(`Arquivo enviado excede o tamanho máximo permitido (${maxMbLabel})`);
    }
    return Buffer.from(bytes);
  }

  private destroyBodyStream(body: unknown): void {
    if (
      body &&
      typeof body === 'object' &&
      'destroy' in body &&
      typeof (body as { destroy: unknown }).destroy === 'function'
    ) {
      (body as { destroy: () => void }).destroy();
    }
  }

  async putObjectBuffer(fileKey: string, body: Buffer, contentType: string): Promise<void> {
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: fileKey,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async deleteObjectQuietly(fileKey: string): Promise<void> {
    const trimmed = fileKey.trim();
    if (!trimmed) return;
    try {
      await this.s3.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: trimmed,
        }),
      );
    } catch (error) {
      this.logger.warn(`Não foi possível remover objeto S3 '${trimmed}': ${String(error)}`);
    }
  }

  /**
   * Remove múltiplos objetos do bucket S3/R2 em lotes de até 1000 chaves de forma resiliente,
   * sem interromper fluxos de negócio caso algum objeto já não exista.
   */
  async deleteObjectsQuietly(fileKeys: string[]): Promise<void> {
    const uniqueKeys = [...new Set(fileKeys.map((key) => key.trim()).filter(Boolean))];
    if (uniqueKeys.length === 0) return;

    const batchSize = 1000;
    for (let index = 0; index < uniqueKeys.length; index += batchSize) {
      const batch = uniqueKeys.slice(index, index + batchSize);
      try {
        await this.s3.send(
          new DeleteObjectsCommand({
            Bucket: this.bucket,
            Delete: {
              Objects: batch.map((Key) => ({ Key })),
              Quiet: true,
            },
          }),
        );
      } catch (error) {
        this.logger.warn(
          `DeleteObjects em lote falhou (${String(error)}); executando fallback individual para ${batch.length} chave(s).`,
        );
        await Promise.all(batch.map((key) => this.deleteObjectQuietly(key)));
      }
    }
  }
}
