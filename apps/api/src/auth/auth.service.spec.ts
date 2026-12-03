import { BadRequestException, ConflictException, UnauthorizedException } from '@nestjs/common';
import type { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import sharp from 'sharp';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { StorageService } from '../storage/storage.service.js';
import { AuthService } from './auth.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';

describe('AuthService', () => {
  const baseUser = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Daniel',
    nickname: null as string | null,
    email: 'daniel@example.com',
    avatarUrl: null as string | null,
    coupleId: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  it('cadastra novo usuário com hash de senha e retorna accessToken', async () => {
    const createMock = vi.fn().mockResolvedValue(baseUser);
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: createMock,
      },
    } as unknown as PrismaService;
    const jwt = { signAsync: vi.fn().mockResolvedValue('signed-token') } as unknown as JwtService;

    const service = new AuthService(prisma, jwt, {} as StorageService);
    const response = await service.register({
      name: 'Daniel',
      email: 'daniel@example.com',
      password: 'Password123!',
    });

    expect(response.accessToken).toBe('signed-token');
    expect(response.user).toEqual(baseUser);
    const passedData = createMock.mock.calls[0]?.[0]?.data as { passwordHash: string };
    expect(passedData.passwordHash).not.toBe('Password123!');
    await expect(bcrypt.compare('Password123!', passedData.passwordHash)).resolves.toBe(true);
  });

  it('rejeita e-mail duplicado no cadastro', async () => {
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue({ id: baseUser.id }) },
    } as unknown as PrismaService;
    const service = new AuthService(prisma, {} as JwtService, {} as StorageService);

    await expect(
      service.register({ name: 'Daniel', email: 'daniel@example.com', password: 'Password123!' }),
    ).rejects.toThrow(ConflictException);
  });

  it('autentica usuário válido no login e rejeita senha incorreta', async () => {
    const passwordHash = await bcrypt.hash('CorrectPass123!', 4);
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue({ ...baseUser, passwordHash }) },
    } as unknown as PrismaService;
    const jwt = { signAsync: vi.fn().mockResolvedValue('login-token') } as unknown as JwtService;

    const service = new AuthService(prisma, jwt, {} as StorageService);
    const ok = await service.login({ email: baseUser.email, password: 'CorrectPass123!' });
    expect(ok.accessToken).toBe('login-token');
    expect(ok.user).not.toHaveProperty('passwordHash');

    await expect(service.login({ email: baseUser.email, password: 'WrongPassword' })).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('processa avatar 256x256 em WebP e atualiza avatarUrl do usuário', async () => {
    const inputPng = await sharp({
      create: { width: 600, height: 400, channels: 3, background: { r: 240, g: 100, b: 130 } },
    })
      .png()
      .toBuffer();

    let savedBuffer: Buffer | null = null;
    const publicKey = `thumbnails/avatars/${baseUser.id}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`;
    const avatarUrl = `http://localhost:9000/atlas-media/${publicKey}`;

    const storage = {
      parseAndAssertUserAvatarKey: vi.fn(),
      getObjectBuffer: vi.fn().mockResolvedValue(inputPng),
      buildAvatarThumbnailKey: vi.fn().mockReturnValue(publicKey),
      putObjectBuffer: vi.fn(async (_key: string, body: Buffer) => {
        savedBuffer = body;
      }),
      getPublicThumbnailUrl: vi.fn().mockReturnValue(avatarUrl),
      extractManagedPublicKey: vi.fn().mockReturnValue(null),
      deleteObjectQuietly: vi.fn().mockResolvedValue(undefined),
    } as unknown as StorageService;

    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({ id: baseUser.id, avatarUrl: null }),
        update: vi.fn().mockResolvedValue({ ...baseUser, avatarUrl }),
      },
    } as unknown as PrismaService;

    const service = new AuthService(prisma, {} as JwtService, storage);
    const result = await service.updateAvatar(baseUser.id, {
      fileKey: `originals/avatars/${baseUser.id}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png`,
    });

    expect(result.avatarUrl).toBe(avatarUrl);
    expect(savedBuffer).not.toBeNull();
    const meta = await sharp(savedBuffer!).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.width).toBe(256);
    expect(meta.height).toBe(256);
  });

  it('rejeita avatar com conteúdo inválido (não-imagem) e remove arquivo suspeito do S3', async () => {
    const deleteObjectQuietly = vi.fn().mockResolvedValue(undefined);
    const fakeKey = `originals/avatars/${baseUser.id}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png`;

    const storage = {
      parseAndAssertUserAvatarKey: vi.fn(),
      getObjectBuffer: vi.fn().mockResolvedValue(Buffer.from('<script>alert(1)</script>', 'utf8')),
      deleteObjectQuietly,
    } as unknown as StorageService;

    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({ id: baseUser.id, avatarUrl: null }),
      },
    } as unknown as PrismaService;

    const service = new AuthService(prisma, {} as JwtService, storage);
    await expect(service.updateAvatar(baseUser.id, { fileKey: fakeKey })).rejects.toThrow(BadRequestException);
    expect(deleteObjectQuietly).toHaveBeenCalledWith(fakeKey);
  });

  it('valida e atualiza separadamente name e nickname (2..60 caracteres) no cadastro e em updateProfile', async () => {
    const validRegister = plainToInstance(RegisterDto, {
      name: '  Daniel Chagas ',
      nickname: '  Dani  ',
      email: 'daniel@example.com',
      password: 'Password123!',
    });
    expect(await validate(validRegister)).toHaveLength(0);
    expect(validRegister.name).toBe('Daniel Chagas');
    expect(validRegister.nickname).toBe('Dani');

    const validDto = plainToInstance(UpdateProfileDto, {
      name: '  Daniel   Chagas  ',
      nickname: '  Amor  ',
    });
    expect(await validate(validDto)).toHaveLength(0);
    expect(validDto.name).toBe('Daniel Chagas');
    expect(validDto.nickname).toBe('Amor');

    const shortDto = plainToInstance(UpdateProfileDto, { name: 'A' });
    expect(await validate(shortDto)).not.toHaveLength(0);

    const tooLongNicknameDto = plainToInstance(UpdateProfileDto, { nickname: 'X'.repeat(61) });
    expect(await validate(tooLongNicknameDto)).not.toHaveLength(0);

    const clearNicknameDto = plainToInstance(UpdateProfileDto, { nickname: '   ' });
    expect(await validate(clearNicknameDto)).toHaveLength(0);
    expect(clearNicknameDto.nickname).toBeNull();

    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({ ...baseUser }),
        update: vi.fn().mockResolvedValue({ ...baseUser, name: 'Daniel Chagas', nickname: 'Amor' }),
      },
    } as unknown as PrismaService;

    const service = new AuthService(prisma, {} as JwtService, {} as StorageService);
    const updated = await service.updateProfile(baseUser.id, validDto);
    expect(updated.name).toBe('Daniel Chagas');
    expect(updated.nickname).toBe('Amor');
    expect(updated).not.toHaveProperty('passwordHash');
  });

  it('deleteAccount remove casal e mídias S3 quando usuário é o único membro restante', async () => {
    const coupleId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const deleteObjectsQuietly = vi.fn().mockResolvedValue(undefined);
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: baseUser.id, coupleId, avatarUrl: null }])
        .mockResolvedValueOnce([{ id: coupleId }]),
      user: {
        findMany: vi.fn().mockResolvedValue([]),
        update: vi.fn().mockResolvedValue({}),
        delete: vi.fn().mockResolvedValue({}),
      },
      media: {
        findMany: vi.fn().mockResolvedValue([
          {
            originalKey: `originals/${coupleId}/foto.jpg`,
            thumbnailKey: `thumbnails/${coupleId}/foto.webp`,
          },
        ]),
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      memory: {
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      couple: {
        delete: vi.fn().mockResolvedValue({}),
      },
    };

    const prisma = {
      $transaction: (fn: (client: typeof tx) => unknown) => fn(tx),
    } as unknown as PrismaService;

    const service = new AuthService(
      prisma,
      {} as JwtService,
      {
        extractManagedPublicKey: vi.fn().mockReturnValue(null),
        deleteObjectsQuietly,
      } as unknown as StorageService,
    );

    await expect(service.deleteAccount(baseUser.id)).resolves.toEqual({ deleted: true });
    expect(tx.couple.delete).toHaveBeenCalledWith({ where: { id: coupleId } });
    expect(tx.user.delete).toHaveBeenCalledWith({ where: { id: baseUser.id } });
    expect(deleteObjectsQuietly).toHaveBeenCalledWith([
      `originals/${coupleId}/foto.jpg`,
      `thumbnails/${coupleId}/foto.webp`,
    ]);
  });

  it('deleteAccount preserva casal e memórias intactas quando há outro parceiro no casal', async () => {
    const coupleId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const partnerId = '22222222-2222-4222-8222-222222222222';
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: baseUser.id, coupleId, avatarUrl: null }])
        .mockResolvedValueOnce([{ id: coupleId }]),
      user: {
        findMany: vi.fn().mockResolvedValue([{ id: partnerId }]),
        update: vi.fn().mockResolvedValue({}),
        delete: vi.fn().mockResolvedValue({}),
      },
      memory: {
        updateMany: vi.fn().mockResolvedValue({ count: 3 }),
        deleteMany: vi.fn(),
      },
      couple: {
        delete: vi.fn(),
      },
    };

    const prisma = {
      $transaction: (fn: (client: typeof tx) => unknown) => fn(tx),
    } as unknown as PrismaService;

    const service = new AuthService(
      prisma,
      {} as JwtService,
      {
        extractManagedPublicKey: vi.fn().mockReturnValue(null),
        deleteObjectsQuietly: vi.fn(),
      } as unknown as StorageService,
    );

    await expect(service.deleteAccount(baseUser.id)).resolves.toEqual({ deleted: true });
    expect(tx.memory.updateMany).toHaveBeenCalledWith({
      where: { coupleId, authorId: baseUser.id },
      data: { authorId: partnerId },
    });
    expect(tx.couple.delete).not.toHaveBeenCalled();
    expect(tx.memory.deleteMany).not.toHaveBeenCalled();
    expect(tx.user.delete).toHaveBeenCalledWith({ where: { id: baseUser.id } });
  });
});
