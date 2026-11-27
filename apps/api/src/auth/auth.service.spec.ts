import { ConflictException, UnauthorizedException } from '@nestjs/common';
import type { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.service.js';

describe('AuthService', () => {
  const baseUser = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Daniel',
    email: 'daniel@example.com',
    avatarUrl: null,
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

    const service = new AuthService(prisma, jwt);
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
    const service = new AuthService(prisma, {} as JwtService);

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

    const service = new AuthService(prisma, jwt);
    const ok = await service.login({ email: baseUser.email, password: 'CorrectPass123!' });
    expect(ok.accessToken).toBe('login-token');
    expect(ok.user).not.toHaveProperty('passwordHash');

    await expect(service.login({ email: baseUser.email, password: 'WrongPassword' })).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
