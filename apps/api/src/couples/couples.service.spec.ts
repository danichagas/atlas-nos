import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { StorageService } from '../storage/storage.service.js';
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

  it('atualiza o nome do casal em updateMyCouple e exclui perfil + mídias S3 em deleteMyCouple', async () => {
    const deleteObjectsQuietly = vi.fn().mockResolvedValue(undefined);
    const tx = {
      couple: {
        findUnique: vi.fn().mockResolvedValue({ id: coupleId }),
        delete: vi.fn().mockResolvedValue({}),
      },
      media: {
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      memory: {
        deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
      },
      user: {
        updateMany: vi.fn().mockResolvedValue({ count: 2 }),
      },
    };

    const prisma = {
      couple: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({ id: coupleId })
          .mockResolvedValueOnce({
            id: coupleId,
            name: 'Daniel e Marcelly',
            anniversaryDate: null,
            inviteCode: 'A7K9P2',
            createdAt: new Date('2026-01-02T00:00:00.000Z'),
            users: [
              { id: userA.id, name: userA.name, email: userA.email, avatarUrl: null, createdAt: userA.createdAt },
            ],
          }),
        update: vi.fn().mockResolvedValue({}),
      },
      memory: {
        count: vi.fn().mockResolvedValueOnce(2).mockResolvedValueOnce(1).mockResolvedValueOnce(0),
      },
      media: {
        findMany: vi.fn().mockResolvedValue([
          {
            originalKey: `originals/${coupleId}/m1.jpg`,
            thumbnailKey: `thumbnails/${coupleId}/m1.webp`,
          },
        ]),
      },
      $transaction: (fn: (client: typeof tx) => unknown) => fn(tx),
    } as unknown as PrismaService;

    const storage = { deleteObjectsQuietly } as unknown as StorageService;
    const service = new CouplesService(prisma, storage);

    const updated = await service.updateMyCouple({ ...userA, coupleId }, { name: 'Daniel e Marcelly' });
    expect(updated.name).toBe('Daniel e Marcelly');

    const deleted = await service.deleteMyCouple({ ...userA, coupleId });
    expect(deleted).toEqual({ deleted: true });
    expect(tx.user.updateMany).toHaveBeenCalledWith({
      where: { coupleId },
      data: { coupleId: null },
    });
    expect(tx.couple.delete).toHaveBeenCalledWith({ where: { id: coupleId } });
    expect(deleteObjectsQuietly).toHaveBeenCalledWith([
      `originals/${coupleId}/m1.jpg`,
      `thumbnails/${coupleId}/m1.webp`,
    ]);
  });

  it('aceita e persiste anniversaryDate (YYYY-MM-DD e remoção com null) em create e updateMyCouple', async () => {
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: userA.id, coupleId: null }]),
      couple: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi
          .fn()
          .mockImplementation(
            async ({ data }: { data: { name: string; anniversaryDate: Date | null; inviteCode: string } }) => ({
              id: coupleId,
              name: data.name,
              anniversaryDate: data.anniversaryDate,
              inviteCode: data.inviteCode,
              createdAt: new Date('2026-01-02T00:00:00.000Z'),
              users: [
                { id: userA.id, name: userA.name, email: userA.email, avatarUrl: null, createdAt: userA.createdAt },
              ],
            }),
          ),
      },
    };

    const updateCouple = vi.fn().mockResolvedValue({});
    const prisma = {
      $transaction: (fn: (client: typeof tx) => unknown) => fn(tx),
      couple: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({ id: coupleId })
          .mockResolvedValueOnce({
            id: coupleId,
            name: 'Daniel e Marcelly',
            anniversaryDate: new Date('2024-06-12T12:00:00.000Z'),
            inviteCode: 'A7K9P2',
            createdAt: new Date('2026-01-02T00:00:00.000Z'),
            users: [
              { id: userA.id, name: userA.name, email: userA.email, avatarUrl: null, createdAt: userA.createdAt },
            ],
          })
          .mockResolvedValueOnce({ id: coupleId })
          .mockResolvedValueOnce({
            id: coupleId,
            name: 'Daniel e Marcelly',
            anniversaryDate: null,
            inviteCode: 'A7K9P2',
            createdAt: new Date('2026-01-02T00:00:00.000Z'),
            users: [
              { id: userA.id, name: userA.name, email: userA.email, avatarUrl: null, createdAt: userA.createdAt },
            ],
          }),
        update: updateCouple,
      },
      memory: {
        count: vi.fn().mockResolvedValue(0),
      },
    } as unknown as PrismaService;

    const service = new CouplesService(prisma);

    const created = await service.create(userA.id, {
      name: 'Daniel e Marcelly',
      anniversaryDate: '2024-06-12',
    });
    expect(created.anniversaryDate).toEqual(new Date('2024-06-12T12:00:00.000Z'));

    const updatedWithDate = await service.updateMyCouple({ ...userA, coupleId }, { anniversaryDate: '2024-06-12' });
    expect(updateCouple).toHaveBeenCalledWith({
      where: { id: coupleId },
      data: { anniversaryDate: new Date('2024-06-12T12:00:00.000Z') },
    });
    expect(updatedWithDate.anniversaryDate).toEqual(new Date('2024-06-12T12:00:00.000Z'));

    const clearedDate = await service.updateMyCouple({ ...userA, coupleId }, { anniversaryDate: null });
    expect(updateCouple).toHaveBeenLastCalledWith({
      where: { id: coupleId },
      data: { anniversaryDate: null },
    });
    expect(clearedDate.anniversaryDate).toBeNull();
  });

  it('resolve Presigned GET URL de avatar e retorna nickname de AMBOS os membros do casal em getMyCouple', async () => {
    const partnerId = '22222222-2222-4222-8222-222222222222';
    const resolveStoredAvatarUrl = vi.fn(async (storedUrl: string | null) =>
      storedUrl ? `https://signed-r2.local/${storedUrl.replace('s3://', '')}?sig=ok` : null,
    );

    const prisma = {
      couple: {
        findUnique: vi.fn().mockResolvedValue({
          id: coupleId,
          name: 'Daniel e Marcelly',
          anniversaryDate: null,
          inviteCode: 'A7K9P2',
          createdAt: new Date('2026-01-02T00:00:00.000Z'),
          users: [
            {
              id: userA.id,
              name: 'Daniel Chagas',
              nickname: 'Dani',
              email: userA.email,
              avatarUrl: `s3://thumbnails/avatars/${userA.id}/a.webp`,
              createdAt: userA.createdAt,
            },
            {
              id: partnerId,
              name: 'Marcelly Silva',
              nickname: 'Amor',
              email: 'marcelly@example.com',
              avatarUrl: `s3://thumbnails/avatars/${partnerId}/b.webp`,
              createdAt: userA.createdAt,
            },
          ],
        }),
      },
      memory: {
        count: vi.fn().mockResolvedValue(0),
      },
    } as unknown as PrismaService;

    const storage = { resolveStoredAvatarUrl } as unknown as StorageService;
    const service = new CouplesService(prisma, storage);

    const result = await service.getMyCouple({ ...userA, coupleId });

    expect(resolveStoredAvatarUrl).toHaveBeenCalledTimes(2);
    expect(result.members[0]).toMatchObject({
      id: userA.id,
      name: 'Daniel Chagas',
      nickname: 'Dani',
      avatarUrl: `https://signed-r2.local/thumbnails/avatars/${userA.id}/a.webp?sig=ok`,
    });
    expect(result.members[1]).toMatchObject({
      id: partnerId,
      name: 'Marcelly Silva',
      nickname: 'Amor',
      avatarUrl: `https://signed-r2.local/thumbnails/avatars/${partnerId}/b.webp?sig=ok`,
    });
  });
});
