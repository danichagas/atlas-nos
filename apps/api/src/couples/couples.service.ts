import { ConflictException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { assertCoupleOwnership } from '../common/guards/couple-isolation.guard.js';
import type { AuthenticatedUser } from '../common/types/authenticated-user.type.js';
import { MemoryType } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import type { CoupleMeResponseDto, CoupleResponseDto } from './dto/couple-response.dto.js';
import type { CreateCoupleDto } from './dto/create-couple.dto.js';
import type { JoinCoupleDto } from './dto/join-couple.dto.js';
import type { UpdateCoupleDto } from './dto/update-couple.dto.js';

const INVITE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const INVITE_CODE_LENGTH = 6;
const MAX_COUPLE_MEMBERS = 2;
const MAX_INVITE_GENERATION_ATTEMPTS = 10;

const MEMBER_PUBLIC_SELECT = {
  id: true,
  name: true,
  nickname: true,
  email: true,
  avatarUrl: true,
  createdAt: true,
} as const;

export function generateInviteCode(): string {
  let code = '';
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) {
    code += INVITE_CODE_ALPHABET[randomInt(0, INVITE_CODE_ALPHABET.length)];
  }
  return code;
}

function parseOptionalAnniversaryDate(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T12:00:00.000Z`);
  }
  return new Date(trimmed);
}

@Injectable()
export class CouplesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storageService?: StorageService,
  ) {}

  async create(userId: string, dto: CreateCoupleDto): Promise<CoupleResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const lockedUsers = await tx.$queryRaw<Array<{ id: string; coupleId: string | null }>>`
        SELECT "id", "coupleId" FROM "User" WHERE "id" = ${userId}::uuid FOR UPDATE
      `;
      const currentUser = lockedUsers[0];
      if (!currentUser) {
        throw new NotFoundException('Usuário não encontrado');
      }
      if (currentUser.coupleId) {
        throw new ConflictException('Usuário já pertence a um casal');
      }

      let inviteCode: string | null = null;
      for (let attempt = 0; attempt < MAX_INVITE_GENERATION_ATTEMPTS; attempt++) {
        const candidate = generateInviteCode();
        const existing = await tx.couple.findUnique({
          where: { inviteCode: candidate },
          select: { id: true },
        });
        if (!existing) {
          inviteCode = candidate;
          break;
        }
      }
      if (!inviteCode) {
        throw new InternalServerErrorException('Não foi possível gerar um código de convite único');
      }

      const created = await tx.couple.create({
        data: {
          name: dto.name,
          anniversaryDate: parseOptionalAnniversaryDate(dto.anniversaryDate),
          inviteCode,
          users: {
            connect: { id: userId },
          },
        },
        include: {
          users: {
            select: MEMBER_PUBLIC_SELECT,
            orderBy: { createdAt: 'asc' },
          },
        },
      });

      return {
        id: created.id,
        name: created.name,
        anniversaryDate: created.anniversaryDate,
        inviteCode: created.inviteCode,
        createdAt: created.createdAt,
        members: await this.resolveCoupleMembers(created.users),
      };
    });
  }

  async join(userId: string, dto: JoinCoupleDto): Promise<CoupleResponseDto> {
    const normalizedCode = dto.inviteCode.trim().toUpperCase();

    return this.prisma.$transaction(async (tx) => {
      const lockedCouples = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Couple" WHERE "inviteCode" = ${normalizedCode} FOR UPDATE
      `;
      const targetCouple = lockedCouples[0];
      if (!targetCouple) {
        throw new NotFoundException('Código de convite inválido');
      }

      const lockedUsers = await tx.$queryRaw<Array<{ id: string; coupleId: string | null }>>`
        SELECT "id", "coupleId" FROM "User" WHERE "id" = ${userId}::uuid FOR UPDATE
      `;
      const currentUser = lockedUsers[0];
      if (!currentUser) {
        throw new NotFoundException('Usuário não encontrado');
      }
      if (currentUser.coupleId === targetCouple.id) {
        throw new ConflictException('Você já faz parte deste casal');
      }
      if (currentUser.coupleId !== null) {
        throw new ConflictException('Usuário já pertence a outro casal');
      }

      const memberCount = await tx.user.count({
        where: { coupleId: targetCouple.id },
      });
      if (memberCount >= MAX_COUPLE_MEMBERS) {
        throw new ConflictException('Este casal já atingiu o limite de 2 membros');
      }

      await tx.user.update({
        where: { id: userId },
        data: { coupleId: targetCouple.id },
      });

      const updated = await tx.couple.findUniqueOrThrow({
        where: { id: targetCouple.id },
        include: {
          users: {
            select: MEMBER_PUBLIC_SELECT,
            orderBy: { createdAt: 'asc' },
          },
        },
      });

      return {
        id: updated.id,
        name: updated.name,
        anniversaryDate: updated.anniversaryDate,
        inviteCode: updated.inviteCode,
        createdAt: updated.createdAt,
        members: await this.resolveCoupleMembers(updated.users),
      };
    });
  }

  async getMyCouple(user: AuthenticatedUser): Promise<CoupleMeResponseDto> {
    const coupleId = user.coupleId;
    if (!coupleId) {
      assertCoupleOwnership(coupleId, '');
    }

    const [couple, totalMemories, lockedCapsules, unlockedCapsules] = await Promise.all([
      this.prisma.couple.findUnique({
        where: { id: coupleId },
        include: {
          users: {
            select: MEMBER_PUBLIC_SELECT,
            orderBy: { createdAt: 'asc' },
          },
        },
      }),
      this.prisma.memory.count({
        where: { coupleId },
      }),
      this.prisma.memory.count({
        where: { coupleId, type: MemoryType.CAPSULE, isUnlocked: false },
      }),
      this.prisma.memory.count({
        where: { coupleId, type: MemoryType.CAPSULE, isUnlocked: true },
      }),
    ]);

    if (!couple) {
      throw new NotFoundException('Casal não encontrado');
    }

    assertCoupleOwnership(user.coupleId, couple.id);

    const members = await this.resolveCoupleMembers(couple.users);

    return {
      id: couple.id,
      name: couple.name,
      anniversaryDate: couple.anniversaryDate,
      inviteCode: couple.inviteCode,
      createdAt: couple.createdAt,
      members,
      stats: {
        totalMemories,
        lockedCapsules,
        unlockedCapsules,
      },
    };
  }

  async updateMyCouple(user: AuthenticatedUser, dto: UpdateCoupleDto): Promise<CoupleMeResponseDto> {
    const coupleId = user.coupleId;
    assertCoupleOwnership(coupleId, coupleId ?? '');

    const existing = await this.prisma.couple.findUnique({
      where: { id: coupleId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Casal não encontrado');
    }

    const dataToUpdate: { name?: string; anniversaryDate?: Date | null } = {};
    if (dto.name !== undefined) {
      dataToUpdate.name = dto.name;
    }
    if (dto.anniversaryDate !== undefined) {
      dataToUpdate.anniversaryDate = parseOptionalAnniversaryDate(dto.anniversaryDate);
    }

    if (Object.keys(dataToUpdate).length > 0) {
      await this.prisma.couple.update({
        where: { id: coupleId },
        data: dataToUpdate,
      });
    }

    return this.getMyCouple(user);
  }

  async deleteMyCouple(user: AuthenticatedUser): Promise<{ deleted: true }> {
    const coupleId = user.coupleId;
    assertCoupleOwnership(coupleId, coupleId ?? '');

    const mediaRecords = await this.prisma.media.findMany({
      where: { memory: { coupleId } },
      select: { originalKey: true, thumbnailKey: true },
    });

    const s3KeysToDelete: string[] = [];
    for (const item of mediaRecords) {
      s3KeysToDelete.push(item.originalKey);
      if (item.thumbnailKey) {
        s3KeysToDelete.push(item.thumbnailKey);
      }
    }

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.couple.findUnique({
        where: { id: coupleId },
        select: { id: true },
      });
      if (!existing) {
        throw new NotFoundException('Casal não encontrado');
      }

      await tx.media.deleteMany({ where: { memory: { coupleId } } });
      await tx.memory.deleteMany({ where: { coupleId } });
      await tx.user.updateMany({ where: { coupleId }, data: { coupleId: null } });
      await tx.couple.delete({ where: { id: coupleId } });
    });

    if (s3KeysToDelete.length > 0 && this.storageService) {
      await this.storageService.deleteObjectsQuietly(s3KeysToDelete);
    }

    return { deleted: true };
  }

  private async resolveCoupleMembers(
    users: Array<{
      id: string;
      name: string;
      nickname?: string | null;
      email: string;
      avatarUrl: string | null;
      createdAt: Date;
    }>,
  ) {
    return Promise.all(
      users.map(async (member) => ({
        id: member.id,
        name: member.name,
        nickname: member.nickname ?? null,
        email: member.email,
        avatarUrl:
          member.avatarUrl && typeof this.storageService?.resolveStoredAvatarUrl === 'function'
            ? await this.storageService.resolveStoredAvatarUrl(member.avatarUrl)
            : member.avatarUrl,
        createdAt: member.createdAt,
      })),
    );
  }
}
