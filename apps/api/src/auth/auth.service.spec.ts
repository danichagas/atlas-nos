import { BadRequestException, ConflictException, UnauthorizedException } from '@nestjs/common';
import type { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import sharp from 'sharp';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { StorageService } from '../storage/storage.service.js';
import { AuthService } from './auth.service.js';

describe('AuthService', () => {
  const baseUser = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Daniel',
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
});
