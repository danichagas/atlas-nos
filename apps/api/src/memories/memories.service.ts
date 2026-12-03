import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { assertCoupleOwnership } from '../common/guards/couple-isolation.guard.js';
import type { AuthenticatedUser } from '../common/types/authenticated-user.type.js';
import { MediaStatus, MemoryType } from '../generated/prisma/enums.js';
import { getInitialMemoryUnlockState } from '../prisma/memory-defaults.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QueueService } from '../queue/queue.service.js';
import { StorageService } from '../storage/storage.service.js';
import {
  evaluateCapsuleUnlock,
  type LockedCapsuleResponse,
  type RawMediaRecord,
  type RawMemoryRecord,
  serializeMemoryForClient,
} from './capsule-security.js';
import type { AttemptUnlockDto } from './dto/attempt-unlock.dto.js';
import type { CreateMemoryDto } from './dto/create-memory.dto.js';
import type {
  MemoryAuthorResponseDto,
  MemoryItemResponseDto,
  MemoryMediaItemResponseDto,
} from './dto/memory-response.dto.js';
import type { UpdateMemoryDto } from './dto/update-memory.dto.js';

interface MemorySqlRow {
  id: string;
  coupleId: string;
  authorId: string;
  title: string;
  content: string;
  type: MemoryType;
  lat: number;
  lng: number;
  placeName: string | null;
  memoryDate: Date;
  unlockAt: Date | null;
  unlockRadiusMeters: number | null;
  isUnlocked: boolean;
  unlockedAt: Date | null;
  createdAt: Date;
}

interface AttemptUnlockSqlRow extends MemorySqlRow {
  distanceMeters: number;
  withinRadius: boolean;
}

@Injectable()
export class MemoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storageService: StorageService,
    private readonly queueService: QueueService,
  ) {}

  async create(user: AuthenticatedUser, dto: CreateMemoryDto): Promise<MemoryItemResponseDto | LockedCapsuleResponse> {
    const coupleId = user.coupleId;
    assertCoupleOwnership(coupleId, coupleId ?? '');

    if (dto.type === MemoryType.CAPSULE) {
      if (!dto.unlockAt && dto.unlockRadiusMeters === undefined) {
        throw new BadRequestException(
          'Cápsulas do tempo exigem ao menos uma regra de abertura (unlockAt e/ou unlockRadiusMeters)',
        );
      }
    } else if (dto.unlockAt !== undefined || dto.unlockRadiusMeters !== undefined) {
      throw new BadRequestException('unlockAt e unlockRadiusMeters só podem ser informados quando type = CAPSULE');
    }

    const mediaInputs = dto.media ?? [];
    const seenKeys = new Set<string>();
    for (const item of mediaInputs) {
      this.storageService.parseAndAssertCoupleOriginalKey(coupleId, item.fileKey);
      const normalizedKey = item.fileKey.trim().toLowerCase();
      if (seenKeys.has(normalizedKey)) {
        throw new BadRequestException('Não é permitido anexar o mesmo arquivo de mídia mais de uma vez');
      }
      seenKeys.add(normalizedKey);
    }

    const isUnlocked = getInitialMemoryUnlockState(dto.type);
    const unlockAt = dto.type === MemoryType.CAPSULE && dto.unlockAt ? new Date(dto.unlockAt) : null;
    const unlockRadiusMeters =
      dto.type === MemoryType.CAPSULE && dto.unlockRadiusMeters !== undefined ? dto.unlockRadiusMeters : null;
    const memoryDate = new Date(dto.memoryDate);
    const placeName = dto.placeName ?? null;
    const memoryId = randomUUID();

    const { createdMemory, createdMedia } = await this.prisma.$transaction(async (tx) => {
      if (mediaInputs.length > 0) {
        const alreadyBoundCount = await tx.media.count({
          where: {
            originalKey: {
              in: mediaInputs.map((item) => item.fileKey.trim()),
            },
          },
        });
        if (alreadyBoundCount > 0) {
          throw new BadRequestException('Uma ou mais mídias informadas já pertencem a outra lembrança');
        }
      }

      const insertedRows = await tx.$queryRaw<MemorySqlRow[]>`
        INSERT INTO "Memory" (
          "id",
          "coupleId",
          "authorId",
          "title",
          "content",
          "type",
          "location",
          "placeName",
          "memoryDate",
          "unlockAt",
          "unlockRadiusMeters",
          "isUnlocked",
          "unlockedAt"
        )
        VALUES (
          ${memoryId}::uuid,
          ${coupleId}::uuid,
          ${user.id}::uuid,
          ${dto.title},
          ${dto.content},
          ${dto.type}::"MemoryType",
          ST_SetSRID(ST_MakePoint(${dto.lng}, ${dto.lat}), 4326)::geography,
          ${placeName},
          ${memoryDate},
          ${unlockAt},
          ${unlockRadiusMeters},
          ${isUnlocked},
          NULL
        )
        RETURNING
          "id",
          "coupleId",
          "authorId",
          "title",
          "content",
          "type",
          ST_Y("location"::geometry) AS "lat",
          ST_X("location"::geometry) AS "lng",
          "placeName",
          "memoryDate",
          "unlockAt",
          "unlockRadiusMeters",
          "isUnlocked",
          "unlockedAt",
          "createdAt"
      `;

      const memoryRow = insertedRows[0]!;
      const mediaRows: RawMediaRecord[] = [];

      for (const item of mediaInputs) {
        const mediaRow = await tx.media.create({
          data: {
            memoryId: memoryRow.id,
            originalKey: item.fileKey,
            mimeType: item.mimeType,
            positionX: item.positionX ?? 50,
            positionY: item.positionY ?? 50,
            zoom: item.zoom ?? 1,
            status: MediaStatus.PENDING,
          },
        });
        mediaRows.push(mediaRow);
      }

      return { createdMemory: memoryRow, createdMedia: mediaRows };
    });

    if (isUnlocked) {
      for (const media of createdMedia) {
        this.queueService.publishMediaProcessJob({
          mediaId: media.id,
          originalKey: media.originalKey,
        });
      }
    }

    const authorMap = isUnlocked ? await this.resolveAuthorsById([createdMemory.authorId]) : new Map();

    return serializeMemoryForClient(
      { ...createdMemory, author: authorMap.get(createdMemory.authorId), media: createdMedia },
      (media) => this.resolveMediaUrls(media),
    );
  }

  async findAllForCouple(user: AuthenticatedUser): Promise<Array<MemoryItemResponseDto | LockedCapsuleResponse>> {
    const coupleId = user.coupleId;
    assertCoupleOwnership(coupleId, coupleId ?? '');

    const rows = await this.prisma.$queryRaw<MemorySqlRow[]>`
      SELECT
        m."id",
        m."coupleId",
        m."authorId",
        m."title",
        CASE
          WHEN m."type" = 'CAPSULE'::"MemoryType" AND m."isUnlocked" = false THEN ''
          ELSE m."content"
        END AS "content",
        m."type",
        ST_Y(m."location"::geometry) AS "lat",
        ST_X(m."location"::geometry) AS "lng",
        m."placeName",
        m."memoryDate",
        m."unlockAt",
        m."unlockRadiusMeters",
        m."isUnlocked",
        m."unlockedAt",
        m."createdAt"
      FROM "Memory" m
      WHERE m."coupleId" = ${coupleId}::uuid
      ORDER BY m."memoryDate" DESC, m."createdAt" DESC
    `;

    const unlockedRows = rows.filter((row) => row.type !== MemoryType.CAPSULE || row.isUnlocked);
    const unlockedMemoryIds = unlockedRows.map((row) => row.id);
    const unlockedAuthorIds = [...new Set(unlockedRows.map((row) => row.authorId))];

    const mediaByMemoryId = new Map<string, RawMediaRecord[]>();
    const [mediaRecords, authorMap] = await Promise.all([
      unlockedMemoryIds.length > 0
        ? this.prisma.media.findMany({
            where: { memoryId: { in: unlockedMemoryIds } },
            orderBy: { createdAt: 'asc' },
          })
        : Promise.resolve([] as RawMediaRecord[]),
      this.resolveAuthorsById(unlockedAuthorIds),
    ]);

    for (const item of mediaRecords) {
      const list = mediaByMemoryId.get(item.memoryId) ?? [];
      list.push(item);
      mediaByMemoryId.set(item.memoryId, list);
    }

    return Promise.all(
      rows.map((row) => {
        const fullRecord: RawMemoryRecord = {
          ...row,
          author: authorMap.get(row.authorId),
          media: mediaByMemoryId.get(row.id) ?? [],
        };
        return serializeMemoryForClient(fullRecord, (media) => this.resolveMediaUrls(media));
      }),
    );
  }

  async attemptUnlock(
    user: AuthenticatedUser,
    memoryId: string,
    dto: AttemptUnlockDto,
  ): Promise<MemoryItemResponseDto | LockedCapsuleResponse> {
    const coupleId = user.coupleId;
    assertCoupleOwnership(coupleId, coupleId ?? '');

    const rows = await this.prisma.$queryRaw<AttemptUnlockSqlRow[]>`
      SELECT
        m."id",
        m."coupleId",
        m."authorId",
        m."title",
        m."content",
        m."type",
        ST_Y(m."location"::geometry) AS "lat",
        ST_X(m."location"::geometry) AS "lng",
        m."placeName",
        m."memoryDate",
        m."unlockAt",
        m."unlockRadiusMeters",
        m."isUnlocked",
        m."unlockedAt",
        m."createdAt",
        ST_Distance(
          m."location",
          ST_SetSRID(ST_MakePoint(${dto.currentLng}, ${dto.currentLat}), 4326)::geography
        ) AS "distanceMeters",
        CASE
          WHEN m."unlockRadiusMeters" IS NULL THEN true
          ELSE ST_DWithin(
            m."location",
            ST_SetSRID(ST_MakePoint(${dto.currentLng}, ${dto.currentLat}), 4326)::geography,
            m."unlockRadiusMeters"
          )
        END AS "withinRadius"
      FROM "Memory" m
      WHERE m."id" = ${memoryId}::uuid
    `;

    const target = rows[0];
    if (!target) {
      throw new NotFoundException('Memória ou cápsula não encontrada');
    }

    assertCoupleOwnership(coupleId, target.coupleId);

    if (target.type !== MemoryType.CAPSULE || target.isUnlocked) {
      const [existingMedia, authorMap] = await Promise.all([
        this.prisma.media.findMany({
          where: { memoryId: target.id },
          orderBy: { createdAt: 'asc' },
        }),
        this.resolveAuthorsById([target.authorId]),
      ]);
      return serializeMemoryForClient(
        { ...target, author: authorMap.get(target.authorId), media: existingMedia },
        (media) => this.resolveMediaUrls(media),
      );
    }

    const evaluation = evaluateCapsuleUnlock({
      unlockAt: target.unlockAt,
      unlockRadiusMeters: target.unlockRadiusMeters,
      withinRadius: Boolean(target.withinRadius),
      distanceMeters: Number(target.distanceMeters),
    });

    if (!evaluation.canUnlock) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        message: evaluation.message,
        reasons: evaluation.reasons,
        remainingMeters: evaluation.remainingMeters,
        distanceMeters: evaluation.distanceMeters,
        unlockAt: target.unlockAt,
      });
    }

    const now = new Date();
    await this.prisma.$executeRaw`
      UPDATE "Memory"
      SET "isUnlocked" = true, "unlockedAt" = ${now}
      WHERE "id" = ${target.id}::uuid AND "coupleId" = ${coupleId}::uuid
    `;

    const unlockedMedia = await this.prisma.media.findMany({
      where: { memoryId: target.id },
      orderBy: { createdAt: 'asc' },
    });

    for (const media of unlockedMedia) {
      if (media.status === MediaStatus.PENDING && !media.thumbnailKey) {
        this.queueService.publishMediaProcessJob({
          mediaId: media.id,
          originalKey: media.originalKey,
        });
      }
    }

    const authorMap = await this.resolveAuthorsById([target.authorId]);

    return serializeMemoryForClient(
      {
        ...target,
        author: authorMap.get(target.authorId),
        isUnlocked: true,
        unlockedAt: now,
        media: unlockedMedia,
      },
      (media) => this.resolveMediaUrls(media),
    );
  }

  async update(
    user: AuthenticatedUser,
    memoryId: string,
    dto: UpdateMemoryDto,
  ): Promise<MemoryItemResponseDto | LockedCapsuleResponse> {
    const coupleId = user.coupleId;
    assertCoupleOwnership(coupleId, coupleId ?? '');

    const existingRows = await this.prisma.$queryRaw<MemorySqlRow[]>`
      SELECT
        m."id",
        m."coupleId",
        m."authorId",
        m."title",
        m."content",
        m."type",
        ST_Y(m."location"::geometry) AS "lat",
        ST_X(m."location"::geometry) AS "lng",
        m."placeName",
        m."memoryDate",
        m."unlockAt",
        m."unlockRadiusMeters",
        m."isUnlocked",
        m."unlockedAt",
        m."createdAt"
      FROM "Memory" m
      WHERE m."id" = ${memoryId}::uuid
    `;

    const existing = existingRows[0];
    if (!existing) {
      throw new NotFoundException('Memória ou cápsula não encontrada');
    }

    assertCoupleOwnership(coupleId, existing.coupleId);

    const isLockedCapsule = existing.type === MemoryType.CAPSULE && !existing.isUnlocked;

    const nextTitle = dto.title ?? existing.title;
    const nextPlaceName = dto.placeName !== undefined ? dto.placeName : existing.placeName;
    const nextMemoryDate = dto.memoryDate !== undefined ? new Date(dto.memoryDate) : existing.memoryDate;
    const nextLat = dto.lat !== undefined ? dto.lat : Number(existing.lat);
    const nextLng = dto.lng !== undefined ? dto.lng : Number(existing.lng);

    if (isLockedCapsule) {
      if (dto.content !== undefined || dto.media !== undefined || dto.removeMedia !== undefined) {
        throw new BadRequestException('Não é permitido alterar o conteúdo ou a mídia de uma cápsula ainda trancada');
      }

      const nextUnlockAt =
        dto.unlockAt === undefined ? existing.unlockAt : dto.unlockAt ? new Date(dto.unlockAt) : null;
      const nextUnlockRadiusMeters =
        dto.unlockRadiusMeters === undefined ? existing.unlockRadiusMeters : dto.unlockRadiusMeters;

      if (!nextUnlockAt && nextUnlockRadiusMeters === null) {
        throw new BadRequestException(
          'Cápsulas do tempo exigem ao menos uma regra de abertura (unlockAt e/ou unlockRadiusMeters)',
        );
      }

      const updatedLockedRows = await this.prisma.$queryRaw<MemorySqlRow[]>`
        UPDATE "Memory"
        SET
          "title" = ${nextTitle},
          "placeName" = ${nextPlaceName},
          "memoryDate" = ${nextMemoryDate},
          "location" = ST_SetSRID(ST_MakePoint(${nextLng}, ${nextLat}), 4326)::geography,
          "unlockAt" = ${nextUnlockAt},
          "unlockRadiusMeters" = ${nextUnlockRadiusMeters}
        WHERE "id" = ${existing.id}::uuid AND "coupleId" = ${coupleId}::uuid
        RETURNING
          "id",
          "coupleId",
          "authorId",
          "title",
          '' AS "content",
          "type",
          ST_Y("location"::geometry) AS "lat",
          ST_X("location"::geometry) AS "lng",
          "placeName",
          "memoryDate",
          "unlockAt",
          "unlockRadiusMeters",
          "isUnlocked",
          "unlockedAt",
          "createdAt"
      `;

      const updatedLocked = updatedLockedRows[0]!;
      return serializeMemoryForClient({ ...updatedLocked, media: [] }, (media) => this.resolveMediaUrls(media));
    }

    if (existing.type === MemoryType.MEMORY && (dto.unlockAt !== undefined || dto.unlockRadiusMeters !== undefined)) {
      throw new BadRequestException('unlockAt e unlockRadiusMeters só podem ser informados quando type = CAPSULE');
    }

    const newFileKeys: string[] = [];
    if (dto.media) {
      const seenKeys = new Set<string>();
      for (const item of dto.media) {
        if (item.fileKey !== undefined) {
          if (!item.mimeType) {
            throw new BadRequestException('mimeType é obrigatório ao enviar um novo fileKey');
          }
          this.storageService.parseAndAssertCoupleOriginalKey(coupleId, item.fileKey);
          const normalizedKey = item.fileKey.trim().toLowerCase();
          if (seenKeys.has(normalizedKey)) {
            throw new BadRequestException('Não é permitido anexar o mesmo arquivo de mídia mais de uma vez');
          }
          seenKeys.add(normalizedKey);
          newFileKeys.push(item.fileKey.trim());
        }
      }
    }

    const existingMedia = await this.prisma.media.findMany({
      where: { memoryId: existing.id },
      orderBy: { createdAt: 'asc' },
    });

    const nextContent = dto.content ?? existing.content;
    const keysToDelete: string[] = [];
    const newlyCreatedMedia: RawMediaRecord[] = [];

    const { updatedMemory, finalMedia } = await this.prisma.$transaction(async (tx) => {
      if (newFileKeys.length > 0) {
        const alreadyBoundCount = await tx.media.count({
          where: {
            originalKey: { in: newFileKeys },
            memoryId: { not: existing.id },
          },
        });
        if (alreadyBoundCount > 0) {
          throw new BadRequestException('Uma ou mais mídias informadas já pertencem a outra lembrança');
        }
      }

      const updatedRows = await tx.$queryRaw<MemorySqlRow[]>`
        UPDATE "Memory"
        SET
          "title" = ${nextTitle},
          "content" = ${nextContent},
          "placeName" = ${nextPlaceName},
          "memoryDate" = ${nextMemoryDate},
          "location" = ST_SetSRID(ST_MakePoint(${nextLng}, ${nextLat}), 4326)::geography
        WHERE "id" = ${existing.id}::uuid AND "coupleId" = ${coupleId}::uuid
        RETURNING
          "id",
          "coupleId",
          "authorId",
          "title",
          "content",
          "type",
          ST_Y("location"::geometry) AS "lat",
          ST_X("location"::geometry) AS "lng",
          "placeName",
          "memoryDate",
          "unlockAt",
          "unlockRadiusMeters",
          "isUnlocked",
          "unlockedAt",
          "createdAt"
      `;

      const memoryRow = updatedRows[0]!;
      const shouldRemoveAllMedia = dto.removeMedia === true || (Array.isArray(dto.media) && dto.media.length === 0);

      if (shouldRemoveAllMedia) {
        for (const oldMedia of existingMedia) {
          keysToDelete.push(oldMedia.originalKey);
          if (oldMedia.thumbnailKey) {
            keysToDelete.push(oldMedia.thumbnailKey);
          }
        }
        if (existingMedia.length > 0) {
          await tx.media.deleteMany({ where: { memoryId: existing.id } });
        }
        return { updatedMemory: memoryRow, finalMedia: [] as RawMediaRecord[] };
      }

      if (Array.isArray(dto.media) && dto.media.length > 0) {
        const keptMediaIds = new Set<string>();
        const nextMediaList: RawMediaRecord[] = [];

        for (const item of dto.media) {
          if (item.fileKey !== undefined) {
            const createdRow = await tx.media.create({
              data: {
                memoryId: existing.id,
                originalKey: item.fileKey,
                mimeType: item.mimeType!,
                positionX: item.positionX ?? 50,
                positionY: item.positionY ?? 50,
                zoom: item.zoom ?? 1,
                status: MediaStatus.PENDING,
              },
            });
            nextMediaList.push(createdRow);
            newlyCreatedMedia.push(createdRow);
          } else {
            const targetExisting = item.id
              ? existingMedia.find((candidate) => candidate.id === item.id)
              : existingMedia[0];

            if (!targetExisting || keptMediaIds.has(targetExisting.id)) {
              throw new BadRequestException('Mídia existente informada não pertence a esta lembrança');
            }

            keptMediaIds.add(targetExisting.id);
            const updatedRow = await tx.media.update({
              where: { id: targetExisting.id },
              data: {
                ...(item.positionX !== undefined ? { positionX: item.positionX } : {}),
                ...(item.positionY !== undefined ? { positionY: item.positionY } : {}),
                ...(item.zoom !== undefined ? { zoom: item.zoom } : {}),
              },
            });
            nextMediaList.push(updatedRow);
          }
        }

        for (const oldMedia of existingMedia) {
          if (!keptMediaIds.has(oldMedia.id)) {
            await tx.media.delete({ where: { id: oldMedia.id } });
            keysToDelete.push(oldMedia.originalKey);
            if (oldMedia.thumbnailKey) {
              keysToDelete.push(oldMedia.thumbnailKey);
            }
          }
        }

        return { updatedMemory: memoryRow, finalMedia: nextMediaList };
      }

      return { updatedMemory: memoryRow, finalMedia: existingMedia };
    });

    if (keysToDelete.length > 0) {
      await this.cleanupStorageKeys(keysToDelete);
    }

    for (const createdMedia of newlyCreatedMedia) {
      this.queueService.publishMediaProcessJob({
        mediaId: createdMedia.id,
        originalKey: createdMedia.originalKey,
      });
    }

    const authorMap = await this.resolveAuthorsById([updatedMemory.authorId]);

    return serializeMemoryForClient(
      { ...updatedMemory, author: authorMap.get(updatedMemory.authorId), media: finalMedia },
      (media) => this.resolveMediaUrls(media),
    );
  }

  async remove(user: AuthenticatedUser, memoryId: string): Promise<void> {
    const coupleId = user.coupleId;
    assertCoupleOwnership(coupleId, coupleId ?? '');

    const existing = await this.prisma.memory.findUnique({
      where: { id: memoryId },
      select: {
        id: true,
        coupleId: true,
        media: {
          select: {
            originalKey: true,
            thumbnailKey: true,
          },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('Memória ou cápsula não encontrada');
    }

    assertCoupleOwnership(coupleId, existing.coupleId);

    await this.prisma.memory.delete({
      where: { id: existing.id },
    });

    const keysToDelete: string[] = [];
    for (const media of existing.media) {
      keysToDelete.push(media.originalKey);
      if (media.thumbnailKey) {
        keysToDelete.push(media.thumbnailKey);
      }
    }

    if (keysToDelete.length > 0) {
      await this.cleanupStorageKeys(keysToDelete);
    }
  }

  private async cleanupStorageKeys(keys: string[]): Promise<void> {
    if (typeof this.storageService.deleteObjectsQuietly === 'function') {
      await this.storageService.deleteObjectsQuietly(keys);
      return;
    }
    await Promise.all(keys.map((key) => this.storageService.deleteObjectQuietly(key)));
  }

  private async resolveAuthorsById(authorIds: string[]): Promise<Map<string, MemoryAuthorResponseDto>> {
    const result = new Map<string, MemoryAuthorResponseDto>();
    const uniqueIds = [...new Set(authorIds.filter(Boolean))];
    if (uniqueIds.length === 0 || typeof this.prisma.user?.findMany !== 'function') {
      return result;
    }

    const users = await this.prisma.user.findMany({
      where: { id: { in: uniqueIds } },
      select: {
        id: true,
        name: true,
        nickname: true,
        avatarUrl: true,
      },
    });

    await Promise.all(
      users.map(async (author) => {
        const resolvedAvatarUrl =
          author.avatarUrl && typeof this.storageService.resolveStoredAvatarUrl === 'function'
            ? await this.storageService.resolveStoredAvatarUrl(author.avatarUrl)
            : author.avatarUrl;
        result.set(author.id, {
          id: author.id,
          name: author.name,
          nickname: author.nickname ?? null,
          avatarUrl: resolvedAvatarUrl,
        });
      }),
    );

    return result;
  }

  private async resolveMediaUrls(mediaList: RawMediaRecord[]): Promise<MemoryMediaItemResponseDto[]> {
    return Promise.all(
      mediaList.map(async (item) => {
        let thumbnailUrl: string | null = null;
        if (item.thumbnailKey) {
          thumbnailUrl =
            typeof this.storageService.resolveThumbnailUrl === 'function'
              ? await this.storageService.resolveThumbnailUrl(item.thumbnailKey)
              : this.storageService.getPublicThumbnailUrl(item.thumbnailKey);
        }

        return {
          id: item.id,
          mimeType: item.mimeType,
          status: item.status,
          originalUrl: await this.storageService.createPresignedDownloadUrl(item.originalKey),
          thumbnailUrl,
          positionX: item.positionX ?? 50,
          positionY: item.positionY ?? 50,
          zoom: item.zoom ?? 1,
        };
      }),
    );
  }
}
