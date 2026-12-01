import sharp from 'sharp';
import { MediaStatus, MemoryType } from '../generated/prisma/enums.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { StorageService } from '../storage/storage.service.js';
import { MediaProcessorService } from './media-processor.service.js';

describe('MediaProcessorService', () => {
  const coupleId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const mediaId = '11111111-1111-4111-8111-111111111111';
  const originalKey = `originals/${coupleId}/22222222-2222-4222-8222-222222222222.png`;

  it('redimensiona imagem para WebP (400px), envia ao MinIO em thumbnails/{coupleId}/{uuid}.webp e marca PROCESSED', async () => {
    const samplePng = await sharp({
      create: {
        width: 1200,
        height: 900,
        channels: 3,
        background: { r: 40, g: 120, b: 220 },
      },
    })
      .png()
      .toBuffer();

    let uploadedBuffer: Buffer | null = null;
    let uploadedContentType = '';
    let uploadedKey = '';

    const storage = {
      extractCoupleFromOriginalKey: vi.fn().mockReturnValue({
        coupleId,
        fileUuid: '22222222-2222-4222-8222-222222222222',
      }),
      getObjectBuffer: vi.fn().mockResolvedValue(samplePng),
      buildThumbnailKey: vi.fn().mockReturnValue(`thumbnails/${coupleId}/33333333-3333-4333-8333-333333333333.webp`),
      putObjectBuffer: vi.fn(async (key: string, body: Buffer, contentType: string) => {
        uploadedKey = key;
        uploadedBuffer = body;
        uploadedContentType = contentType;
      }),
    } as unknown as StorageService;

    const updateMedia = vi.fn().mockResolvedValue({});
    const prisma = {
      media: {
        findUnique: vi.fn().mockResolvedValue({
          id: mediaId,
          memory: { coupleId },
        }),
        update: updateMedia,
      },
    } as unknown as PrismaService;

    const processor = new MediaProcessorService(prisma, storage);
    const result = await processor.processMediaJob({ mediaId, originalKey });

    expect(result?.thumbnailKey).toBe(`thumbnails/${coupleId}/33333333-3333-4333-8333-333333333333.webp`);
    expect(uploadedKey).toBe(`thumbnails/${coupleId}/33333333-3333-4333-8333-333333333333.webp`);
    expect(uploadedContentType).toBe('image/webp');
    expect(uploadedBuffer).not.toBeNull();

    const metadata = await sharp(uploadedBuffer!).metadata();
    expect(metadata.format).toBe('webp');
    expect(metadata.width).toBe(400);
    expect(metadata.height).toBe(300);

    expect(updateMedia).toHaveBeenCalledWith({
      where: { id: mediaId },
      data: {
        thumbnailKey: `thumbnails/${coupleId}/33333333-3333-4333-8333-333333333333.webp`,
        status: MediaStatus.PROCESSED,
      },
    });
  });

  it('não gera thumbnail pública enquanto a cápsula estiver trancada (isUnlocked = false)', async () => {
    const putObjectBuffer = vi.fn();
    const storage = {
      extractCoupleFromOriginalKey: vi.fn().mockReturnValue({
        coupleId,
        fileUuid: '22222222-2222-4222-8222-222222222222',
      }),
      getObjectBuffer: vi.fn(),
      putObjectBuffer,
    } as unknown as StorageService;

    const prisma = {
      media: {
        findUnique: vi.fn().mockResolvedValue({
          id: mediaId,
          memory: {
            coupleId,
            type: MemoryType.CAPSULE,
            isUnlocked: false,
          },
        }),
      },
    } as unknown as PrismaService;

    const processor = new MediaProcessorService(prisma, storage);
    const result = await processor.processMediaJob({ mediaId, originalKey });

    expect(result).toBeNull();
    expect(putObjectBuffer).not.toHaveBeenCalled();
  });

  it('rejeita arquivo corrompido ou com conteúdo não-imagem mesmo com extensão .png', async () => {
    const storage = {
      extractCoupleFromOriginalKey: vi.fn().mockReturnValue({
        coupleId,
        fileUuid: '22222222-2222-4222-8222-222222222222',
      }),
      getObjectBuffer: vi.fn().mockResolvedValue(Buffer.from('<html>not-an-image</html>', 'utf8')),
      putObjectBuffer: vi.fn(),
    } as unknown as StorageService;

    const prisma = {
      media: {
        findUnique: vi.fn().mockResolvedValue({
          id: mediaId,
          memory: { coupleId, type: MemoryType.MEMORY, isUnlocked: true },
        }),
      },
    } as unknown as PrismaService;

    const processor = new MediaProcessorService(prisma, storage);
    await expect(processor.processMediaJob({ mediaId, originalKey })).rejects.toThrow();
  });

  it('preserva a proporção original em fotos verticais (retrato) sem corte destrutivo', async () => {
    const portraitJpg = await sharp({
      create: {
        width: 900,
        height: 1600,
        channels: 3,
        background: { r: 180, g: 90, b: 110 },
      },
    })
      .jpeg()
      .toBuffer();

    let generatedBuffer: Buffer | null = null;
    const storage = {
      extractCoupleFromOriginalKey: vi.fn().mockReturnValue({
        coupleId,
        fileUuid: '22222222-2222-4222-8222-222222222222',
      }),
      getObjectBuffer: vi.fn().mockResolvedValue(portraitJpg),
      buildThumbnailKey: vi.fn().mockReturnValue(`thumbnails/${coupleId}/33333333-3333-4333-8333-333333333333.webp`),
      putObjectBuffer: vi.fn(async (_key: string, body: Buffer) => {
        generatedBuffer = body;
      }),
    } as unknown as StorageService;

    const prisma = {
      media: {
        findUnique: vi.fn().mockResolvedValue({
          id: mediaId,
          memory: { coupleId, type: MemoryType.MEMORY, isUnlocked: true },
        }),
        update: vi.fn().mockResolvedValue({}),
      },
    } as unknown as PrismaService;

    const processor = new MediaProcessorService(prisma, storage);
    await processor.processMediaJob({ mediaId, originalKey });

    const meta = await sharp(generatedBuffer!).metadata();
    expect(meta.width).toBe(400);
    expect(meta.height).toBe(711);
  });
});
