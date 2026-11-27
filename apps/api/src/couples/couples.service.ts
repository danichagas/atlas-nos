import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { assertCoupleOwnership } from '../common/guards/couple-isolation.guard.js';
import type { AuthenticatedUser } from '../common/types/authenticated-user.type.js';
import { MemoryType } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CoupleMeResponseDto, CoupleResponseDto } from './dto/couple-response.dto.js';
import type { CreateCoupleDto } from './dto/create-couple.dto.js';
import type { JoinCoupleDto } from './dto/join-couple.dto.js';

const INVITE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const INVITE_CODE_LENGTH = 6;
const MAX_COUPLE_MEMBERS = 2;
const MAX_INVITE_GENERATION_ATTEMPTS = 10;

const MEMBER_PUBLIC_SELECT = {
  id: true,
  name: true,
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

@Injectable()
export class CouplesService {
  constructor(private readonly prisma: PrismaService) {}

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
          anniversaryDate: dto.anniversaryDate ? new Date(dto.anniversaryDate) : null,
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
        members: created.users,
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
        members: updated.users,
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

    return {
      id: couple.id,
      name: couple.name,
      anniversaryDate: couple.anniversaryDate,
      inviteCode: couple.inviteCode,
      createdAt: couple.createdAt,
      members: couple.users,
      stats: {
        totalMemories,
        lockedCapsules,
        unlockedCapsules,
      },
    };
  }
}
