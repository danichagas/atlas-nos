import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import sharp from 'sharp';
import type { AuthenticatedUser } from '../common/types/authenticated-user.type.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreatePresignedUrlDto, PresignedUrlResponseDto } from '../storage/dto/presigned-url.dto.js';
import { ALLOWED_SHARP_FORMATS, MAX_AVATAR_FILE_BYTES, MAX_IMAGE_INPUT_PIXELS } from '../storage/storage.constants.js';
import { StorageService } from '../storage/storage.service.js';
import type { AuthResponseDto, UserProfileDto } from './dto/auth-response.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import type { UpdateAvatarDto } from './dto/update-avatar.dto.js';
import type { UpdateProfileDto } from './dto/update-profile.dto.js';

const BCRYPT_ROUNDS = 12;
const AVATAR_SIZE_PX = 256;

const USER_PUBLIC_SELECT = {
  id: true,
  name: true,
  nickname: true,
  email: true,
  avatarUrl: true,
  coupleId: true,
  createdAt: true,
} as const;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly storageService: StorageService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResponseDto> {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException('Este e-mail já está cadastrado');
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);

    let user: AuthenticatedUser;
    try {
      user = await this.prisma.user.create({
        data: {
          name: dto.name,
          nickname: dto.nickname ?? null,
          email: dto.email,
          passwordHash,
          avatarUrl: dto.avatarUrl ?? null,
        },
        select: USER_PUBLIC_SELECT,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Este e-mail já está cadastrado');
      }
      throw error;
    }

    return this.buildAuthResponse(user);
  }

  async login(dto: LoginDto): Promise<AuthResponseDto> {
    const record = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (!record) {
      throw new UnauthorizedException('E-mail ou senha inválidos');
    }

    const passwordMatches = await bcrypt.compare(dto.password, record.passwordHash);
    if (!passwordMatches) {
      throw new UnauthorizedException('E-mail ou senha inválidos');
    }

    const user: AuthenticatedUser = {
      id: record.id,
      name: record.name,
      nickname: record.nickname ?? null,
      email: record.email,
      avatarUrl: record.avatarUrl,
      coupleId: record.coupleId,
      createdAt: record.createdAt,
    };

    return this.buildAuthResponse(user);
  }

  async updateProfile(userId: string, dto: UpdateProfileDto): Promise<UserProfileDto> {
    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: USER_PUBLIC_SELECT,
    });
    if (!existing) {
      throw new NotFoundException('Usuário não encontrado');
    }

    const dataToUpdate: { name?: string; nickname?: string | null } = {};
    if (dto.name !== undefined) {
      dataToUpdate.name = dto.name;
    }
    if (dto.nickname !== undefined) {
      dataToUpdate.nickname = dto.nickname;
    }

    if (Object.keys(dataToUpdate).length === 0) {
      return this.resolveUserProfile(existing);
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: dataToUpdate,
      select: USER_PUBLIC_SELECT,
    });

    return this.resolveUserProfile(updated);
  }

  async deleteAccount(userId: string): Promise<{ deleted: true }> {
    const s3KeysToRemove: string[] = [];

    await this.prisma.$transaction(async (tx) => {
      const lockedUsers = await tx.$queryRaw<Array<{ id: string; coupleId: string | null; avatarUrl: string | null }>>`
        SELECT "id", "coupleId", "avatarUrl" FROM "User" WHERE "id" = ${userId}::uuid FOR UPDATE
      `;
      const currentUser = lockedUsers[0];
      if (!currentUser) {
        throw new NotFoundException('Usuário não encontrado');
      }

      const ownAvatarKey = this.storageService.extractManagedPublicKey?.(currentUser.avatarUrl) ?? null;
      if (ownAvatarKey) {
        s3KeysToRemove.push(ownAvatarKey);
      }

      if (currentUser.coupleId) {
        const coupleId = currentUser.coupleId;
        await tx.$queryRaw`
          SELECT "id" FROM "Couple" WHERE "id" = ${coupleId}::uuid FOR UPDATE
        `;

        const otherMembers = await tx.user.findMany({
          where: {
            coupleId,
            id: { not: userId },
          },
          select: { id: true },
          orderBy: { createdAt: 'asc' },
        });

        if (otherMembers.length === 0) {
          // Único membro restante: remove mídias, memórias/cápsulas e o próprio casal antes de apagar o usuário
          const coupleMedia = await tx.media.findMany({
            where: { memory: { coupleId } },
            select: { originalKey: true, thumbnailKey: true },
          });
          for (const item of coupleMedia) {
            s3KeysToRemove.push(item.originalKey);
            if (item.thumbnailKey) {
              s3KeysToRemove.push(item.thumbnailKey);
            }
          }

          await tx.media.deleteMany({ where: { memory: { coupleId } } });
          await tx.memory.deleteMany({ where: { coupleId } });
          await tx.user.update({ where: { id: userId }, data: { coupleId: null } });
          await tx.couple.delete({ where: { id: coupleId } });
        } else {
          // Há parceiro ativo: transfere autoria das memórias para preservar o acervo do casal intacto (evitando ON DELETE CASCADE)
          const remainingPartnerId = otherMembers[0]!.id;
          await tx.memory.updateMany({
            where: { coupleId, authorId: userId },
            data: { authorId: remainingPartnerId },
          });
          await tx.user.update({
            where: { id: userId },
            data: { coupleId: null },
          });
        }
      }

      await tx.user.delete({ where: { id: userId } });
    });

    if (s3KeysToRemove.length > 0 && typeof this.storageService.deleteObjectsQuietly === 'function') {
      await this.storageService.deleteObjectsQuietly(s3KeysToRemove);
    }

    return { deleted: true };
  }

  createAvatarUploadUrl(userId: string, dto: CreatePresignedUrlDto): Promise<PresignedUrlResponseDto> {
    return this.storageService.createAvatarPresignedUploadUrl(userId, dto);
  }

  async updateAvatar(userId: string, dto: UpdateAvatarDto): Promise<UserProfileDto> {
    this.storageService.parseAndAssertUserAvatarKey(userId, dto.fileKey);

    const current = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, avatarUrl: true },
    });
    if (!current) {
      throw new NotFoundException('Usuário não encontrado');
    }

    let originalBuffer: Buffer;
    try {
      originalBuffer = await this.storageService.getObjectBuffer(dto.fileKey, MAX_AVATAR_FILE_BYTES);
    } catch (error) {
      await this.storageService.deleteObjectQuietly(dto.fileKey);
      throw error;
    }

    let avatarWebpBuffer: Buffer;
    try {
      const metadata = await sharp(originalBuffer, { limitInputPixels: MAX_IMAGE_INPUT_PIXELS }).metadata();
      if (
        !metadata.format ||
        !ALLOWED_SHARP_FORMATS.includes(metadata.format as (typeof ALLOWED_SHARP_FORMATS)[number])
      ) {
        throw new BadRequestException('O arquivo enviado não é uma imagem JPEG, PNG ou WebP válida');
      }

      avatarWebpBuffer = await sharp(originalBuffer, { limitInputPixels: MAX_IMAGE_INPUT_PIXELS })
        .rotate()
        .resize(AVATAR_SIZE_PX, AVATAR_SIZE_PX, { fit: 'cover' })
        .webp({ quality: 85 })
        .toBuffer();
    } catch (error) {
      await this.storageService.deleteObjectQuietly(dto.fileKey);
      if (error instanceof BadRequestException) {
        throw error;
      }
      throw new BadRequestException('O arquivo enviado não pôde ser processado como imagem válida');
    }

    const publicKey = this.storageService.buildAvatarThumbnailKey(userId);
    await this.storageService.putObjectBuffer(publicKey, avatarWebpBuffer, 'image/webp');
    const avatarUrl = this.storageService.getPublicThumbnailUrl(publicKey);

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { avatarUrl },
      select: USER_PUBLIC_SELECT,
    });

    const previousManagedKey = this.storageService.extractManagedPublicKey(current.avatarUrl);
    await Promise.all([
      this.storageService.deleteObjectQuietly(dto.fileKey),
      ...(previousManagedKey && previousManagedKey !== publicKey
        ? [this.storageService.deleteObjectQuietly(previousManagedKey)]
        : []),
    ]);

    return this.resolveUserProfile(updated);
  }

  async resolveUserProfile(user: AuthenticatedUser): Promise<UserProfileDto> {
    const resolvedAvatarUrl =
      user.avatarUrl && typeof this.storageService.resolveStoredAvatarUrl === 'function'
        ? await this.storageService.resolveStoredAvatarUrl(user.avatarUrl)
        : user.avatarUrl;

    return {
      id: user.id,
      name: user.name,
      nickname: user.nickname ?? null,
      email: user.email,
      avatarUrl: resolvedAvatarUrl,
      coupleId: user.coupleId,
      createdAt: user.createdAt,
    };
  }

  async removeAvatar(userId: string): Promise<UserProfileDto> {
    const current = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, avatarUrl: true },
    });
    if (!current) {
      throw new NotFoundException('Usuário não encontrado');
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { avatarUrl: null },
      select: USER_PUBLIC_SELECT,
    });

    const previousManagedKey = this.storageService.extractManagedPublicKey(current.avatarUrl);
    if (previousManagedKey) {
      await this.storageService.deleteObjectQuietly(previousManagedKey);
    }

    return this.resolveUserProfile(updated);
  }

  private async buildAuthResponse(user: AuthenticatedUser): Promise<AuthResponseDto> {
    const resolvedUser = await this.resolveUserProfile(user);
    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
      email: user.email,
    });
    return { accessToken, user: resolvedUser };
  }
}
