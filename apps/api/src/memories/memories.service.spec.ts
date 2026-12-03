import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MediaStatus, MemoryType } from '../generated/prisma/enums.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { QueueService } from '../queue/queue.service.js';
import type { StorageService } from '../storage/storage.service.js';
import { CreateMemoryMediaDto } from './dto/create-memory.dto.js';
import { MemoriesService } from './memories.service.js';

describe('MemoriesService', () => {
  const coupleId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const otherCoupleId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const user = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Daniel',
    email: 'daniel@example.com',
    avatarUrl: null,
    coupleId,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  function makeStorageMock(): StorageService {
    return {
      parseAndAssertCoupleOriginalKey: vi.fn(),
      createPresignedDownloadUrl: vi.fn().mockResolvedValue('https://signed.local/original.jpg'),
      getPublicThumbnailUrl: vi.fn((key: string) => `http://localhost:9000/atlas-media/${key}`),
    } as unknown as StorageService;
  }

  it('GET /memories omite content e media para cápsulas trancadas sem consultar mídias delas', async () => {
    const lockedId = '22222222-2222-4222-8222-222222222222';
    const memoryId = '33333333-3333-4333-8333-333333333333';

    const findManyMedia = vi.fn().mockResolvedValue([
      {
        id: '44444444-4444-4444-8444-444444444444',
        memoryId,
        originalKey: `originals/${coupleId}/55555555-5555-4555-8555-555555555555.jpg`,
        thumbnailKey: `thumbnails/${coupleId}/66666666-6666-4666-8666-666666666666.webp`,
        mimeType: 'image/jpeg',
        status: MediaStatus.PROCESSED,
        createdAt: new Date('2026-06-12T00:00:00.000Z'),
      },
    ]);

    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([
        {
          id: lockedId,
          coupleId,
          authorId: user.id,
          title: 'Cápsula Trancada',
          content: '',
          type: MemoryType.CAPSULE,
          lat: -23.55,
          lng: -46.63,
          placeName: 'Segredo',
          memoryDate: new Date('2026-06-12T00:00:00.000Z'),
          unlockAt: new Date('2028-01-01T00:00:00.000Z'),
          unlockRadiusMeters: 150,
          isUnlocked: false,
          unlockedAt: null,
          createdAt: new Date('2026-06-12T00:00:00.000Z'),
        },
        {
          id: memoryId,
          coupleId,
          authorId: user.id,
          title: 'Memória Aberta',
          content: 'Texto visível',
          type: MemoryType.MEMORY,
          lat: -23.56,
          lng: -46.64,
          placeName: 'Praia',
          memoryDate: new Date('2026-06-10T00:00:00.000Z'),
          unlockAt: null,
          unlockRadiusMeters: null,
          isUnlocked: true,
          unlockedAt: null,
          createdAt: new Date('2026-06-10T00:00:00.000Z'),
        },
      ]),
      media: { findMany: findManyMedia },
    } as unknown as PrismaService;

    const service = new MemoriesService(prisma, makeStorageMock(), {
      publishMediaProcessJob: vi.fn(),
    } as unknown as QueueService);
    const items = await service.findAllForCouple(user);

    expect(findManyMedia).toHaveBeenCalledWith({
      where: { memoryId: { in: [memoryId] } },
      orderBy: { createdAt: 'asc' },
    });

    expect(items[0]).toEqual({
      id: lockedId,
      type: MemoryType.CAPSULE,
      title: 'Cápsula Trancada',
      content: null,
      lat: -23.55,
      lng: -46.63,
      unlockAt: new Date('2028-01-01T00:00:00.000Z'),
      unlockRadiusMeters: 150,
      isUnlocked: false,
      media: [],
    });

    expect(items[1]?.content).toBe('Texto visível');
    expect(items[1]?.media).toHaveLength(1);
  });

  it('exige ao menos unlockAt ou unlockRadiusMeters ao criar CAPSULE', async () => {
    const service = new MemoriesService({} as PrismaService, makeStorageMock(), {
      publishMediaProcessJob: vi.fn(),
    } as unknown as QueueService);

    await expect(
      service.create(user, {
        title: 'Sem regra',
        content: 'Texto',
        type: MemoryType.CAPSULE,
        lat: -23.55,
        lng: -46.63,
        memoryDate: '2026-06-12T00:00:00.000Z',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('attemptUnlock retorna 403 Forbidden com distância restante quando fora do raio PostGIS', async () => {
    const capsuleId = '77777777-7777-4777-8777-777777777777';
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([
        {
          id: capsuleId,
          coupleId,
          authorId: user.id,
          title: 'Cápsula do Parque',
          content: 'Segredo escondido',
          type: MemoryType.CAPSULE,
          lat: -23.5874,
          lng: -46.6576,
          placeName: 'Ibirapuera',
          memoryDate: new Date('2026-06-12T00:00:00.000Z'),
          unlockAt: null,
          unlockRadiusMeters: 150,
          isUnlocked: false,
          unlockedAt: null,
          createdAt: new Date('2026-06-12T00:00:00.000Z'),
          distanceMeters: 490,
          withinRadius: false,
        },
      ]),
    } as unknown as PrismaService;

    const service = new MemoriesService(prisma, makeStorageMock(), {} as QueueService);

    try {
      await service.attemptUnlock(user, capsuleId, { currentLat: -23.59, currentLng: -46.66 });
      expect.unreachable('Deveria lançar ForbiddenException');
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenException);
      const response = (error as ForbiddenException).getResponse() as { message: string; remainingMeters: number };
      expect(response.message).toBe('Faltam 340 metros para chegar ao local');
      expect(response.remainingMeters).toBe(340);
    }
  });

  it('attemptUnlock bloqueia acesso a cápsula de outro casal (isolamento multi-tenant)', async () => {
    const capsuleId = '77777777-7777-4777-8777-777777777777';
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([
        {
          id: capsuleId,
          coupleId: otherCoupleId,
          authorId: '99999999-9999-4999-8999-999999999999',
          title: 'Outro Casal',
          content: 'Privado',
          type: MemoryType.CAPSULE,
          lat: -23.5874,
          lng: -46.6576,
          placeName: null,
          memoryDate: new Date(),
          unlockAt: null,
          unlockRadiusMeters: 150,
          isUnlocked: false,
          unlockedAt: null,
          createdAt: new Date(),
          distanceMeters: 0,
          withinRadius: true,
        },
      ]),
    } as unknown as PrismaService;

    const service = new MemoriesService(prisma, makeStorageMock(), {} as QueueService);
    await expect(
      service.attemptUnlock(user, capsuleId, { currentLat: -23.5874, currentLng: -46.6576 }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('attemptUnlock atualiza isUnlocked = true e retorna conteúdo + fotos quando condições são satisfeitas', async () => {
    const capsuleId = '77777777-7777-4777-8777-777777777777';
    const executeRaw = vi.fn().mockResolvedValue(1);
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([
        {
          id: capsuleId,
          coupleId,
          authorId: user.id,
          title: 'Cápsula do Parque',
          content: 'Surpresa desbloqueada!',
          type: MemoryType.CAPSULE,
          lat: -23.5874,
          lng: -46.6576,
          placeName: 'Ibirapuera',
          memoryDate: new Date('2026-06-12T00:00:00.000Z'),
          unlockAt: new Date('2020-01-01T00:00:00.000Z'),
          unlockRadiusMeters: 150,
          isUnlocked: false,
          unlockedAt: null,
          createdAt: new Date('2026-06-12T00:00:00.000Z'),
          distanceMeters: 35,
          withinRadius: true,
        },
      ]),
      $executeRaw: executeRaw,
      media: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: '88888888-8888-4888-8888-888888888888',
            memoryId: capsuleId,
            originalKey: `originals/${coupleId}/99999999-9999-4999-8999-999999999999.webp`,
            thumbnailKey: `thumbnails/${coupleId}/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.webp`,
            mimeType: 'image/webp',
            status: MediaStatus.PROCESSED,
            createdAt: new Date('2026-06-12T00:00:00.000Z'),
          },
        ]),
      },
    } as unknown as PrismaService;

    const service = new MemoriesService(prisma, makeStorageMock(), {} as QueueService);
    const unlocked = await service.attemptUnlock(user, capsuleId, {
      currentLat: -23.5875,
      currentLng: -46.6577,
    });

    expect(executeRaw).toHaveBeenCalledTimes(1);
    expect(unlocked.isUnlocked).toBe(true);
    expect(unlocked.content).toBe('Surpresa desbloqueada!');
    expect(unlocked.media).toHaveLength(1);
  });

  it('remove exclui memória do próprio casal, limpa objetos S3 e bloqueia exclusão de outro casal', async () => {
    const memoryId = '77777777-7777-4777-8777-777777777777';
    const deleteObjectQuietly = vi.fn().mockResolvedValue(undefined);
    const storage = {
      ...makeStorageMock(),
      deleteObjectQuietly,
    } as unknown as StorageService;

    const deleteMemory = vi.fn().mockResolvedValue({});
    const prisma = {
      memory: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({
            id: memoryId,
            coupleId,
            media: [
              {
                originalKey: `originals/${coupleId}/a.jpg`,
                thumbnailKey: `thumbnails/${coupleId}/a.webp`,
              },
            ],
          })
          .mockResolvedValueOnce({
            id: memoryId,
            coupleId: otherCoupleId,
            media: [],
          }),
        delete: deleteMemory,
      },
    } as unknown as PrismaService;

    const service = new MemoriesService(prisma, storage, {} as QueueService);
    await service.remove(user, memoryId);

    expect(deleteMemory).toHaveBeenCalledWith({ where: { id: memoryId } });
    expect(deleteObjectQuietly).toHaveBeenCalledTimes(2);

    await expect(service.remove(user, memoryId)).rejects.toThrow(ForbiddenException);
  });

  it('não publica thumbnail pública ao criar cápsula trancada e enfileira somente após desbloqueio', async () => {
    const publishMediaProcessJob = vi.fn();
    const fileKey = `originals/${coupleId}/55555555-5555-4555-8555-555555555555.jpg`;
    const capsuleId = '77777777-7777-4777-8777-777777777777';
    const mediaId = '88888888-8888-4888-8888-888888888888';

    const tx = {
      media: {
        count: vi.fn().mockResolvedValue(0),
        create: vi.fn().mockResolvedValue({
          id: mediaId,
          memoryId: capsuleId,
          originalKey: fileKey,
          thumbnailKey: null,
          mimeType: 'image/jpeg',
          status: MediaStatus.PENDING,
          createdAt: new Date('2026-06-12T00:00:00.000Z'),
        }),
      },
      $queryRaw: vi.fn().mockResolvedValue([
        {
          id: capsuleId,
          coupleId,
          authorId: user.id,
          title: 'Cápsula Secreta',
          content: 'Segredo guardado',
          type: MemoryType.CAPSULE,
          lat: -23.55,
          lng: -46.63,
          placeName: null,
          memoryDate: new Date('2026-06-12T00:00:00.000Z'),
          unlockAt: new Date('2020-01-01T00:00:00.000Z'),
          unlockRadiusMeters: 100,
          isUnlocked: false,
          unlockedAt: null,
          createdAt: new Date('2026-06-12T00:00:00.000Z'),
        },
      ]),
    };

    const prisma = {
      $transaction: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
      $queryRaw: vi.fn().mockResolvedValue([
        {
          id: capsuleId,
          coupleId,
          authorId: user.id,
          title: 'Cápsula Secreta',
          content: 'Segredo guardado',
          type: MemoryType.CAPSULE,
          lat: -23.55,
          lng: -46.63,
          placeName: null,
          memoryDate: new Date('2026-06-12T00:00:00.000Z'),
          unlockAt: new Date('2020-01-01T00:00:00.000Z'),
          unlockRadiusMeters: 100,
          isUnlocked: false,
          unlockedAt: null,
          createdAt: new Date('2026-06-12T00:00:00.000Z'),
          distanceMeters: 10,
          withinRadius: true,
        },
      ]),
      $executeRaw: vi.fn().mockResolvedValue(1),
      media: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: mediaId,
            memoryId: capsuleId,
            originalKey: fileKey,
            thumbnailKey: null,
            mimeType: 'image/jpeg',
            status: MediaStatus.PENDING,
            createdAt: new Date('2026-06-12T00:00:00.000Z'),
          },
        ]),
      },
    } as unknown as PrismaService;

    const service = new MemoriesService(prisma, makeStorageMock(), {
      publishMediaProcessJob,
    } as unknown as QueueService);

    const created = await service.create(user, {
      title: 'Cápsula Secreta',
      content: 'Segredo guardado',
      type: MemoryType.CAPSULE,
      lat: -23.55,
      lng: -46.63,
      memoryDate: '2026-06-12T00:00:00.000Z',
      unlockRadiusMeters: 100,
      media: [{ fileKey, mimeType: 'image/jpeg' }],
    });

    expect(created.content).toBeNull();
    expect(created.media).toEqual([]);
    expect(publishMediaProcessJob).not.toHaveBeenCalled();

    await service.attemptUnlock(user, capsuleId, { currentLat: -23.55, currentLng: -46.63 });
    expect(publishMediaProcessJob).toHaveBeenCalledWith({
      mediaId,
      originalKey: fileKey,
    });
  });

  it('bloqueia reutilização ou duplicação de originalKey na criação de memória', async () => {
    const fileKey = `originals/${coupleId}/55555555-5555-4555-8555-555555555555.jpg`;
    const service = new MemoriesService({} as PrismaService, makeStorageMock(), {
      publishMediaProcessJob: vi.fn(),
    } as unknown as QueueService);

    await expect(
      service.create(user, {
        title: 'Duplicada',
        content: 'Texto',
        type: MemoryType.MEMORY,
        lat: -23.55,
        lng: -46.63,
        memoryDate: '2026-06-12T00:00:00.000Z',
        media: [
          { fileKey, mimeType: 'image/jpeg' },
          { fileKey, mimeType: 'image/jpeg' },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('valida limites de positionX (0..100), positionY (0..100) e zoom (1..2) no CreateMemoryMediaDto', async () => {
    const validKey = `originals/${coupleId}/55555555-5555-4555-8555-555555555555.jpg`;

    const validDto = plainToInstance(CreateMemoryMediaDto, {
      fileKey: validKey,
      mimeType: 'image/jpeg',
      positionX: 32.5,
      positionY: 78,
      zoom: 1.45,
    });
    expect(await validate(validDto)).toHaveLength(0);

    const outOfRangeX = plainToInstance(CreateMemoryMediaDto, {
      fileKey: validKey,
      mimeType: 'image/jpeg',
      positionX: -5,
      positionY: 50,
      zoom: 1,
    });
    expect((await validate(outOfRangeX)).some((e) => e.property === 'positionX')).toBe(true);

    const outOfRangeY = plainToInstance(CreateMemoryMediaDto, {
      fileKey: validKey,
      mimeType: 'image/jpeg',
      positionX: 50,
      positionY: 105,
      zoom: 1,
    });
    expect((await validate(outOfRangeY)).some((e) => e.property === 'positionY')).toBe(true);

    const outOfRangeZoomLow = plainToInstance(CreateMemoryMediaDto, {
      fileKey: validKey,
      mimeType: 'image/jpeg',
      zoom: 0.8,
    });
    expect((await validate(outOfRangeZoomLow)).some((e) => e.property === 'zoom')).toBe(true);

    const outOfRangeZoomHigh = plainToInstance(CreateMemoryMediaDto, {
      fileKey: validKey,
      mimeType: 'image/jpeg',
      zoom: 2.5,
    });
    expect((await validate(outOfRangeZoomHigh)).some((e) => e.property === 'zoom')).toBe(true);
  });

  it('persiste e retorna positionX, positionY e zoom em GET /memories e attempt-unlock sem vazar em cápsula trancada', async () => {
    const lockedCapsuleId = '22222222-2222-4222-8222-222222222222';
    const openMemoryId = '33333333-3333-4333-8333-333333333333';

    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([
        {
          id: lockedCapsuleId,
          coupleId,
          authorId: user.id,
          title: 'Cápsula Trancada',
          content: '',
          type: MemoryType.CAPSULE,
          lat: -23.55,
          lng: -46.63,
          placeName: null,
          memoryDate: new Date('2026-06-12T00:00:00.000Z'),
          unlockAt: new Date('2028-01-01T00:00:00.000Z'),
          unlockRadiusMeters: 150,
          isUnlocked: false,
          unlockedAt: null,
          createdAt: new Date('2026-06-12T00:00:00.000Z'),
        },
        {
          id: openMemoryId,
          coupleId,
          authorId: user.id,
          title: 'Memória Enquadrada',
          content: 'Foto ajustada',
          type: MemoryType.MEMORY,
          lat: -23.56,
          lng: -46.64,
          placeName: 'Restaurante',
          memoryDate: new Date('2026-06-12T00:00:00.000Z'),
          unlockAt: null,
          unlockRadiusMeters: null,
          isUnlocked: true,
          unlockedAt: null,
          createdAt: new Date('2026-06-12T00:00:00.000Z'),
        },
      ]),
      media: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: '44444444-4444-4444-8444-444444444444',
            memoryId: openMemoryId,
            originalKey: `originals/${coupleId}/55555555-5555-4555-8555-555555555555.jpg`,
            thumbnailKey: `thumbnails/${coupleId}/66666666-6666-4666-8666-666666666666.webp`,
            mimeType: 'image/jpeg',
            positionX: 24.5,
            positionY: 68.2,
            zoom: 1.35,
            status: MediaStatus.PROCESSED,
            createdAt: new Date('2026-06-12T00:00:00.000Z'),
          },
        ]),
      },
    } as unknown as PrismaService;

    const service = new MemoriesService(prisma, makeStorageMock(), {
      publishMediaProcessJob: vi.fn(),
    } as unknown as QueueService);

    const list = await service.findAllForCouple(user);
    expect(list[0]?.media).toEqual([]);
    expect(JSON.stringify(list[0])).not.toContain('positionX');

    expect(list[1]?.media[0]).toMatchObject({
      positionX: 24.5,
      positionY: 68.2,
      zoom: 1.35,
    });
  });

  describe('PATCH /memories/:id (update)', () => {
    it('garante isolamento multi-tenant: retorna 404 quando inexistente e 403 quando pertence a outro casal', async () => {
      const memoryId = '77777777-7777-4777-8777-777777777777';
      const prisma = {
        $queryRaw: vi
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([
            {
              id: memoryId,
              coupleId: otherCoupleId,
              authorId: '99999999-9999-4999-8999-999999999999',
              title: 'Memória de Outro Casal',
              content: 'Privado',
              type: MemoryType.MEMORY,
              lat: -23.55,
              lng: -46.63,
              placeName: null,
              memoryDate: new Date('2026-06-12T00:00:00.000Z'),
              unlockAt: null,
              unlockRadiusMeters: null,
              isUnlocked: true,
              unlockedAt: null,
              createdAt: new Date('2026-06-12T00:00:00.000Z'),
            },
          ]),
      } as unknown as PrismaService;

      const service = new MemoriesService(prisma, makeStorageMock(), {} as QueueService);

      await expect(service.update(user, memoryId, { title: 'Tentativa' })).rejects.toThrow(NotFoundException);
      await expect(service.update(user, memoryId, { title: 'Tentativa' })).rejects.toThrow(ForbiddenException);
    });

    it('atualiza textos, coordenadas PostGIS e apenas o enquadramento da foto existente sem reenviar ao S3', async () => {
      const memoryId = '33333333-3333-4333-8333-333333333333';
      const existingMediaId = '44444444-4444-4444-8444-444444444444';
      const existingMediaRecord = {
        id: existingMediaId,
        memoryId,
        originalKey: `originals/${coupleId}/55555555-5555-4555-8555-555555555555.jpg`,
        thumbnailKey: `thumbnails/${coupleId}/66666666-6666-4666-8666-666666666666.webp`,
        mimeType: 'image/jpeg',
        positionX: 50,
        positionY: 50,
        zoom: 1,
        status: MediaStatus.PROCESSED,
        createdAt: new Date('2026-06-12T00:00:00.000Z'),
      };

      const updateMedia = vi.fn().mockResolvedValue({
        ...existingMediaRecord,
        positionX: 28,
        positionY: 72,
        zoom: 1.6,
      });

      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([
          {
            id: memoryId,
            coupleId,
            authorId: user.id,
            title: 'Jantar Especial Editado',
            content: 'Relato atualizado',
            type: MemoryType.MEMORY,
            lat: -20.3155,
            lng: -40.3128,
            placeName: 'Restaurante Atlântico',
            memoryDate: new Date('2026-07-01T12:00:00.000Z'),
            unlockAt: null,
            unlockRadiusMeters: null,
            isUnlocked: true,
            unlockedAt: null,
            createdAt: new Date('2026-06-12T00:00:00.000Z'),
          },
        ]),
        media: {
          update: updateMedia,
          delete: vi.fn(),
        },
      };

      const prisma = {
        $queryRaw: vi.fn().mockResolvedValue([
          {
            id: memoryId,
            coupleId,
            authorId: user.id,
            title: 'Jantar Especial',
            content: 'Relato original',
            type: MemoryType.MEMORY,
            lat: -23.55,
            lng: -46.63,
            placeName: 'Antigo Local',
            memoryDate: new Date('2026-06-12T00:00:00.000Z'),
            unlockAt: null,
            unlockRadiusMeters: null,
            isUnlocked: true,
            unlockedAt: null,
            createdAt: new Date('2026-06-12T00:00:00.000Z'),
          },
        ]),
        media: {
          findMany: vi.fn().mockResolvedValue([existingMediaRecord]),
        },
        $transaction: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
      } as unknown as PrismaService;

      const deleteObjectsQuietly = vi.fn().mockResolvedValue(undefined);
      const publishMediaProcessJob = vi.fn();
      const storage = {
        ...makeStorageMock(),
        deleteObjectsQuietly,
      } as unknown as StorageService;

      const service = new MemoriesService(prisma, storage, {
        publishMediaProcessJob,
      } as unknown as QueueService);

      const updated = await service.update(user, memoryId, {
        title: 'Jantar Especial Editado',
        content: 'Relato atualizado',
        placeName: 'Restaurante Atlântico',
        memoryDate: '2026-07-01T12:00:00.000Z',
        lat: -20.3155,
        lng: -40.3128,
        media: [
          {
            id: existingMediaId,
            positionX: 28,
            positionY: 72,
            zoom: 1.6,
          },
        ],
      });

      expect(updateMedia).toHaveBeenCalledWith({
        where: { id: existingMediaId },
        data: { positionX: 28, positionY: 72, zoom: 1.6 },
      });
      expect(deleteObjectsQuietly).not.toHaveBeenCalled();
      expect(publishMediaProcessJob).not.toHaveBeenCalled();
      expect(updated.title).toBe('Jantar Especial Editado');
      expect(updated.lat).toBe(-20.3155);
      expect(updated.media[0]).toMatchObject({
        id: existingMediaId,
        positionX: 28,
        positionY: 72,
        zoom: 1.6,
      });
    });

    it('substitui foto apagando objetos antigos no S3/R2 e enfileirando nova thumbnail no RabbitMQ', async () => {
      const memoryId = '33333333-3333-4333-8333-333333333333';
      const oldMedia = {
        id: '44444444-4444-4444-8444-444444444444',
        memoryId,
        originalKey: `originals/${coupleId}/old-photo.jpg`,
        thumbnailKey: `thumbnails/${coupleId}/old-thumb.webp`,
        mimeType: 'image/jpeg',
        positionX: 50,
        positionY: 50,
        zoom: 1,
        status: MediaStatus.PROCESSED,
        createdAt: new Date('2026-06-12T00:00:00.000Z'),
      };
      const newFileKey = `originals/${coupleId}/99999999-9999-4999-8999-999999999999.webp`;
      const newMediaId = 'aaaaaaaa-1111-4111-8111-111111111111';

      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([
          {
            id: memoryId,
            coupleId,
            authorId: user.id,
            title: 'Com Nova Foto',
            content: 'Relato',
            type: MemoryType.MEMORY,
            lat: -23.55,
            lng: -46.63,
            placeName: null,
            memoryDate: new Date('2026-06-12T00:00:00.000Z'),
            unlockAt: null,
            unlockRadiusMeters: null,
            isUnlocked: true,
            unlockedAt: null,
            createdAt: new Date('2026-06-12T00:00:00.000Z'),
          },
        ]),
        media: {
          count: vi.fn().mockResolvedValue(0),
          create: vi.fn().mockResolvedValue({
            id: newMediaId,
            memoryId,
            originalKey: newFileKey,
            thumbnailKey: null,
            mimeType: 'image/webp',
            positionX: 40,
            positionY: 60,
            zoom: 1.25,
            status: MediaStatus.PENDING,
            createdAt: new Date('2026-06-13T00:00:00.000Z'),
          }),
          delete: vi.fn().mockResolvedValue({}),
        },
      };

      const prisma = {
        $queryRaw: vi.fn().mockResolvedValue([
          {
            id: memoryId,
            coupleId,
            authorId: user.id,
            title: 'Com Foto Antiga',
            content: 'Relato',
            type: MemoryType.MEMORY,
            lat: -23.55,
            lng: -46.63,
            placeName: null,
            memoryDate: new Date('2026-06-12T00:00:00.000Z'),
            unlockAt: null,
            unlockRadiusMeters: null,
            isUnlocked: true,
            unlockedAt: null,
            createdAt: new Date('2026-06-12T00:00:00.000Z'),
          },
        ]),
        media: {
          findMany: vi.fn().mockResolvedValue([oldMedia]),
        },
        $transaction: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
      } as unknown as PrismaService;

      const deleteObjectsQuietly = vi.fn().mockResolvedValue(undefined);
      const publishMediaProcessJob = vi.fn();
      const storage = {
        ...makeStorageMock(),
        deleteObjectsQuietly,
      } as unknown as StorageService;

      const service = new MemoriesService(prisma, storage, {
        publishMediaProcessJob,
      } as unknown as QueueService);

      const updated = await service.update(user, memoryId, {
        title: 'Com Nova Foto',
        media: [
          {
            fileKey: newFileKey,
            mimeType: 'image/webp',
            positionX: 40,
            positionY: 60,
            zoom: 1.25,
          },
        ],
      });

      expect(tx.media.delete).toHaveBeenCalledWith({ where: { id: oldMedia.id } });
      expect(deleteObjectsQuietly).toHaveBeenCalledWith([oldMedia.originalKey, oldMedia.thumbnailKey]);
      expect(publishMediaProcessJob).toHaveBeenCalledWith({
        mediaId: newMediaId,
        originalKey: newFileKey,
      });
      expect(updated.media).toHaveLength(1);
      expect(updated.media[0]?.id).toBe(newMediaId);
    });

    it('em cápsula trancada permite editar metadados públicos, bloqueia edição de content/media e NUNCA vaza segredos', async () => {
      const capsuleId = '22222222-2222-4222-8222-222222222222';
      const lockedCapsuleRow = {
        id: capsuleId,
        coupleId,
        authorId: user.id,
        title: 'Cápsula Antiga',
        content: 'CARTA SECRETA CONFIDENCIAL',
        type: MemoryType.CAPSULE,
        lat: -23.55,
        lng: -46.63,
        placeName: 'Local Inicial',
        memoryDate: new Date('2026-06-12T00:00:00.000Z'),
        unlockAt: new Date('2028-01-01T00:00:00.000Z'),
        unlockRadiusMeters: 150,
        isUnlocked: false,
        unlockedAt: null,
        createdAt: new Date('2026-06-12T00:00:00.000Z'),
      };

      const prisma = {
        $queryRaw: vi
          .fn()
          .mockResolvedValueOnce([lockedCapsuleRow])
          .mockResolvedValueOnce([lockedCapsuleRow])
          .mockResolvedValueOnce([
            {
              ...lockedCapsuleRow,
              title: 'Cápsula Renomeada',
              content: '',
              lat: -20.31,
              lng: -40.29,
              unlockRadiusMeters: 300,
            },
          ]),
      } as unknown as PrismaService;

      const service = new MemoriesService(prisma, makeStorageMock(), {
        publishMediaProcessJob: vi.fn(),
      } as unknown as QueueService);

      await expect(
        service.update(user, capsuleId, {
          content: 'Tentativa de sobrescrever carta selada',
        }),
      ).rejects.toThrow(BadRequestException);

      const result = await service.update(user, capsuleId, {
        title: 'Cápsula Renomeada',
        lat: -20.31,
        lng: -40.29,
        unlockRadiusMeters: 300,
      });

      expect(result).toEqual({
        id: capsuleId,
        type: MemoryType.CAPSULE,
        title: 'Cápsula Renomeada',
        content: null,
        lat: -20.31,
        lng: -40.29,
        unlockAt: new Date('2028-01-01T00:00:00.000Z'),
        unlockRadiusMeters: 300,
        isUnlocked: false,
        media: [],
      });
      expect(JSON.stringify(result)).not.toContain('CARTA SECRETA CONFIDENCIAL');
    });

    it('resolve author (name, nickname e avatarUrl assinado) em memórias abertas sem expor em cápsulas trancadas', async () => {
      const lockedId = '22222222-2222-4222-8222-222222222222';
      const openId = '33333333-3333-4333-8333-333333333333';
      const partnerId = '88888888-8888-4888-8888-888888888888';

      const resolveStoredAvatarUrl = vi.fn(async (raw: string | null) =>
        raw ? `https://signed.local/${raw.replace('s3://', '')}` : null,
      );

      const prisma = {
        $queryRaw: vi.fn().mockResolvedValue([
          {
            id: lockedId,
            coupleId,
            authorId: partnerId,
            title: 'Trancada',
            content: '',
            type: MemoryType.CAPSULE,
            lat: -23.55,
            lng: -46.63,
            placeName: null,
            memoryDate: new Date('2026-06-12T00:00:00.000Z'),
            unlockAt: new Date('2028-01-01T00:00:00.000Z'),
            unlockRadiusMeters: 100,
            isUnlocked: false,
            unlockedAt: null,
            createdAt: new Date('2026-06-12T00:00:00.000Z'),
          },
          {
            id: openId,
            coupleId,
            authorId: partnerId,
            title: 'Aberta da Parceira',
            content: 'Nosso café',
            type: MemoryType.MEMORY,
            lat: -23.56,
            lng: -46.64,
            placeName: 'Cafeteria',
            memoryDate: new Date('2026-06-10T00:00:00.000Z'),
            unlockAt: null,
            unlockRadiusMeters: null,
            isUnlocked: true,
            unlockedAt: null,
            createdAt: new Date('2026-06-10T00:00:00.000Z'),
          },
        ]),
        media: { findMany: vi.fn().mockResolvedValue([]) },
        user: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: partnerId,
              name: 'Marcelly Silva',
              nickname: 'Vida',
              avatarUrl: `s3://thumbnails/avatars/${partnerId}/avatar.webp`,
            },
          ]),
        },
      } as unknown as PrismaService;

      const storage = {
        ...makeStorageMock(),
        resolveStoredAvatarUrl,
      } as unknown as StorageService;

      const service = new MemoriesService(prisma, storage, {} as QueueService);
      const list = await service.findAllForCouple(user);

      expect(list[0]).not.toHaveProperty('author');
      expect(list[1]).toMatchObject({
        id: openId,
        author: {
          id: partnerId,
          name: 'Marcelly Silva',
          nickname: 'Vida',
          avatarUrl: `https://signed.local/thumbnails/avatars/${partnerId}/avatar.webp`,
        },
      });
    });
  });
});
