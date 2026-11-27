import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import { CouplesService, generateInviteCode } from './couples.service.js';

describe('CouplesService', () => {
  const userA = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Daniel',
    email: 'daniel@example.com',
    avatarUrl: null,
    coupleId: null as string | null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  const coupleId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  it('gera inviteCode alfanumérico de 6 caracteres', () => {
    for (let i = 0; i < 20; i++) {
      expect(generateInviteCode()).toMatch(/^[A-Z0-9]{6}$/);
    }
  });

  it('cria um casal e vincula o usuário logado', async () => {
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: userA.id, coupleId: null }]),
      couple: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation(async ({ data }: { data: { name: string; inviteCode: string } }) => ({
          id: coupleId,
          name: data.name,
          anniversaryDate: null,
          inviteCode: data.inviteCode,
          createdAt: new Date('2026-01-02T00:00:00.000Z'),
          users: [{ id: userA.id, name: userA.name, email: userA.email, avatarUrl: null, createdAt: userA.createdAt }],
        })),
      },
    };
    const prisma = { $transaction: (fn: (client: typeof tx) => unknown) => fn(tx) } as unknown as PrismaService;

    const service = new CouplesService(prisma);
    const created = await service.create(userA.id, { name: 'Daniel & Maria' });

    expect(created.id).toBe(coupleId);
    expect(created.name).toBe('Daniel & Maria');
    expect(created.inviteCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(created.members).toHaveLength(1);
  });

  it('impede entrada em casal que já atingiu 2 membros', async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: coupleId }])
        .mockResolvedValueOnce([{ id: userA.id, coupleId: null }]),
      user: { count: vi.fn().mockResolvedValue(2) },
    };
    const prisma = { $transaction: (fn: (client: typeof tx) => unknown) => fn(tx) } as unknown as PrismaService;

    const service = new CouplesService(prisma);
    await expect(service.join(userA.id, { inviteCode: 'A7K9P2' })).rejects.toThrow(ConflictException);
  });

  it('rejeita inviteCode inexistente com 404', async () => {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([]) };
    const prisma = { $transaction: (fn: (client: typeof tx) => unknown) => fn(tx) } as unknown as PrismaService;

    const service = new CouplesService(prisma);
    await expect(service.join(userA.id, { inviteCode: 'ZZZZZZ' })).rejects.toThrow(NotFoundException);
  });

  it('retorna dados do casal, membros e estatísticas em getMyCouple', async () => {
    const prisma = {
      couple: {
        findUnique: vi.fn().mockResolvedValue({
          id: coupleId,
          name: 'Daniel & Maria',
          anniversaryDate: null,
          inviteCode: 'A7K9P2',
          createdAt: new Date('2026-01-02T00:00:00.000Z'),
          users: [{ id: userA.id, name: userA.name, email: userA.email, avatarUrl: null, createdAt: userA.createdAt }],
        }),
      },
      memory: {
        count: vi.fn().mockResolvedValueOnce(7).mockResolvedValueOnce(2).mockResolvedValueOnce(1),
      },
    } as unknown as PrismaService;

    const service = new CouplesService(prisma);
    const result = await service.getMyCouple({ ...userA, coupleId });

    expect(result.stats).toEqual({
      totalMemories: 7,
      lockedCapsules: 2,
      unlockedCapsules: 1,
    });

    await expect(service.getMyCouple({ ...userA, coupleId: null })).rejects.toThrow(ForbiddenException);
  });
});
