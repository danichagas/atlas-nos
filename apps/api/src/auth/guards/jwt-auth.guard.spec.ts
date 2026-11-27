import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { JwtService } from '@nestjs/jwt';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

describe('JwtAuthGuard', () => {
  const sampleUser = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Maria',
    email: 'maria@example.com',
    avatarUrl: null,
    coupleId: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  function makeContext(authorization?: string): { ctx: ExecutionContext; req: { headers: { authorization?: string }; user?: unknown } } {
    const req = { headers: { authorization } };
    const ctx = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
    return { ctx, req };
  }

  it('libera rotas marcadas com @Public()', async () => {
    const guard = new JwtAuthGuard(
      { getAllAndOverride: vi.fn().mockReturnValue(true) } as unknown as Reflector,
      {} as JwtService,
      {} as PrismaService,
    );
    const { ctx } = makeContext();
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });

  it('rejeita requisição sem Bearer token', async () => {
    const guard = new JwtAuthGuard(
      { getAllAndOverride: vi.fn().mockReturnValue(false) } as unknown as Reflector,
      {} as JwtService,
      {} as PrismaService,
    );
    const { ctx } = makeContext();
    await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
  });

  it('valida token e injeta o usuário atualizado na requisição', async () => {
    const guard = new JwtAuthGuard(
      { getAllAndOverride: vi.fn().mockReturnValue(false) } as unknown as Reflector,
      { verifyAsync: vi.fn().mockResolvedValue({ sub: sampleUser.id, email: sampleUser.email }) } as unknown as JwtService,
      { user: { findUnique: vi.fn().mockResolvedValue(sampleUser) } } as unknown as PrismaService,
    );
    const { ctx, req } = makeContext('Bearer valid-jwt-token');
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(req.user).toEqual(sampleUser);
  });
});
