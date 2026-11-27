import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { MediaStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import { type MediaProcessJobPayload, THUMBNAIL_WEBP_QUALITY, THUMBNAIL_WIDTH_PX } from './queue.constants.js';

@Injectable()
export class MediaProcessorService {
  private readonly logger = new Logger(MediaProcessorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storageService: StorageService,
  ) {}

  async processMediaJob(payload: MediaProcessJobPayload): Promise<{ thumbnailKey: string } | null> {
    const { coupleId } = this.storageService.extractCoupleFromOriginalKey(payload.originalKey);

    const mediaRecord = await this.prisma.media.findUnique({
      where: { id: payload.mediaId },
      include: {
        memory: {
          select: { coupleId: true },
        },
      },
    });

    if (!mediaRecord) {
      this.logger.warn(`Media ${payload.mediaId} não encontrada no banco; ignorando job.`);
      return null;
    }

    if (mediaRecord.memory.coupleId.toLowerCase() !== coupleId.toLowerCase()) {
      throw new Error(
        `Inconsistência de coupleId para media ${payload.mediaId}: chave=${coupleId}, banco=${mediaRecord.memory.coupleId}`,
      );
    }

    const originalBuffer = await this.storageService.getObjectBuffer(payload.originalKey);

    const thumbnailBuffer = await sharp(originalBuffer)
      .rotate()
      .resize({ width: THUMBNAIL_WIDTH_PX, withoutEnlargement: true })
      .webp({ quality: THUMBNAIL_WEBP_QUALITY })
      .toBuffer();

    const thumbnailKey = this.storageService.buildThumbnailKey(mediaRecord.memory.coupleId);
    await this.storageService.putObjectBuffer(thumbnailKey, thumbnailBuffer, 'image/webp');

    await this.prisma.media.update({
      where: { id: payload.mediaId },
      data: {
        thumbnailKey,
        status: MediaStatus.PROCESSED,
      },
    });

    this.logger.log(`Thumbnail gerada para media ${payload.mediaId}: ${thumbnailKey}`);
    return { thumbnailKey };
  }

  async markMediaFailed(mediaId: string): Promise<void> {
    await this.prisma.media.updateMany({
      where: { id: mediaId },
      data: { status: MediaStatus.FAILED },
    });
  }
}
