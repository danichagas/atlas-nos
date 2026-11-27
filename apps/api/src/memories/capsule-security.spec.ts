import { MediaStatus, MemoryType } from '../generated/prisma/enums.js';
import { evaluateCapsuleUnlock, type RawMemoryRecord, serializeMemoryForClient } from './capsule-security.js';

describe('Capsule Security & Unlock Validation', () => {
  const sampleMedia = [
    {
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      memoryId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      originalKey: 'originals/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.jpg',
      thumbnailKey: 'thumbnails/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/ffffffff-ffff-4fff-8fff-ffffffffffff.webp',
      mimeType: 'image/jpeg',
      status: MediaStatus.PROCESSED,
      createdAt: new Date('2026-06-12T18:30:00.000Z'),
    },
  ];

  const baseCapsule: RawMemoryRecord = {
    id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    coupleId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    authorId: '11111111-1111-4111-8111-111111111111',
    title: 'Carta secreta para 2027',
    content: 'CONTEÚDO SUPER CONFIDENCIAL DA CÁPSULA',
    type: MemoryType.CAPSULE,
    lat: -23.587416,
    lng: -46.657634,
    placeName: 'Parque Ibirapuera',
    memoryDate: new Date('2026-06-12T18:30:00.000Z'),
    unlockAt: new Date('2027-06-12T00:00:00.000Z'),
    unlockRadiusMeters: 150,
    isUnlocked: false,
    unlockedAt: null,
    createdAt: new Date('2026-06-12T18:30:00.000Z'),
    media: sampleMedia,
  };

  describe('serializeMemoryForClient (anti-leak rule)', () => {
    it('NUNCA vaza content, media, chaves S3 ou metadados privados quando CAPSULE está trancada', async () => {
      const resolveMediaSpy = vi.fn();

      const serialized = await serializeMemoryForClient(baseCapsule, resolveMediaSpy);

      expect(resolveMediaSpy).not.toHaveBeenCalled();
      expect(serialized).toEqual({
        id: baseCapsule.id,
        type: MemoryType.CAPSULE,
        title: baseCapsule.title,
        content: null,
        lat: -23.587416,
        lng: -46.657634,
        unlockAt: baseCapsule.unlockAt,
        unlockRadiusMeters: 150,
        isUnlocked: false,
        media: [],
      });

      const rawJson = JSON.stringify(serialized);
      expect(rawJson).not.toContain('CONTEÚDO SUPER CONFIDENCIAL');
      expect(rawJson).not.toContain('originals/');
      expect(rawJson).not.toContain('thumbnails/');
      expect(serialized).not.toHaveProperty('placeName');
      expect(serialized).not.toHaveProperty('authorId');
    });

    it('retorna content completo e mídias assinadas quando CAPSULE já foi desbloqueada', async () => {
      const resolveMediaSpy = vi.fn().mockResolvedValue([
        {
          id: sampleMedia[0]!.id,
          mimeType: 'image/jpeg',
          status: MediaStatus.PROCESSED,
          originalUrl: 'https://signed.local/original.jpg',
          thumbnailUrl: 'http://localhost:9000/atlas-media/thumbnails/thumb.webp',
        },
      ]);

      const unlockedRecord: RawMemoryRecord = {
        ...baseCapsule,
        isUnlocked: true,
        unlockedAt: new Date('2027-06-12T00:05:00.000Z'),
      };

      const serialized = await serializeMemoryForClient(unlockedRecord, resolveMediaSpy);

      expect(resolveMediaSpy).toHaveBeenCalledTimes(1);
      expect(serialized.content).toBe('CONTEÚDO SUPER CONFIDENCIAL DA CÁPSULA');
      expect(serialized.isUnlocked).toBe(true);
      expect(serialized.media).toHaveLength(1);
    });

    it('retorna content e mídias normalmente quando type === MEMORY', async () => {
      const resolveMediaSpy = vi.fn().mockResolvedValue([]);
      const memoryRecord: RawMemoryRecord = {
        ...baseCapsule,
        type: MemoryType.MEMORY,
        isUnlocked: true,
        unlockAt: null,
        unlockRadiusMeters: null,
      };

      const serialized = await serializeMemoryForClient(memoryRecord, resolveMediaSpy);

      expect(serialized.content).toBe(baseCapsule.content);
      expect(serialized.isUnlocked).toBe(true);
    });
  });

  describe('evaluateCapsuleUnlock (unlock validation logic)', () => {
    const now = new Date('2026-11-27T12:00:00.000Z');

    it('bloqueia quando o usuário está fora do raio permitido e calcula metros restantes', () => {
      const result = evaluateCapsuleUnlock({
        unlockAt: null,
        unlockRadiusMeters: 150,
        withinRadius: false,
        distanceMeters: 490,
        now,
      });

      expect(result.canUnlock).toBe(false);
      expect(result.remainingMeters).toBe(340);
      expect(result.message).toBe('Faltam 340 metros para chegar ao local');
    });

    it('bloqueia quando a data futura unlockAt ainda não chegou informando dias restantes', () => {
      const unlockAt = new Date('2026-12-02T12:00:00.000Z'); // +5 dias
      const result = evaluateCapsuleUnlock({
        unlockAt,
        unlockRadiusMeters: null,
        withinRadius: true,
        distanceMeters: 0,
        now,
      });

      expect(result.canUnlock).toBe(false);
      expect(result.message).toBe('Disponível em 5 dias');
    });

    it('informa horas/minutos quando falta menos de 1 dia para unlockAt', () => {
      const inThreeHours = new Date(now.getTime() + 3 * 3_600_000);
      expect(
        evaluateCapsuleUnlock({
          unlockAt: inThreeHours,
          unlockRadiusMeters: null,
          withinRadius: true,
          distanceMeters: 0,
          now,
        }).message,
      ).toBe('Disponível em 3 horas');

      const inTenMinutes = new Date(now.getTime() + 10 * 60_000);
      expect(
        evaluateCapsuleUnlock({
          unlockAt: inTenMinutes,
          unlockRadiusMeters: null,
          withinRadius: true,
          distanceMeters: 0,
          now,
        }).message,
      ).toBe('Disponível em 10 minutos');
    });

    it('combina ambas as razões quando data futura E raio geográfico não foram satisfeitos', () => {
      const unlockAt = new Date('2026-11-30T12:00:00.000Z'); // +3 dias
      const result = evaluateCapsuleUnlock({
        unlockAt,
        unlockRadiusMeters: 100,
        withinRadius: false,
        distanceMeters: 250,
        now,
      });

      expect(result.canUnlock).toBe(false);
      expect(result.reasons).toEqual(['Disponível em 3 dias', 'Faltam 150 metros para chegar ao local']);
      expect(result.message).toBe('Disponível em 3 dias e Faltam 150 metros para chegar ao local');
    });

    it('permite desbloqueio quando unlockAt já passou e ST_DWithin indica dentro do raio', () => {
      const pastUnlock = new Date('2026-11-20T12:00:00.000Z');
      const result = evaluateCapsuleUnlock({
        unlockAt: pastUnlock,
        unlockRadiusMeters: 150,
        withinRadius: true,
        distanceMeters: 42.3,
        now,
      });

      expect(result.canUnlock).toBe(true);
      expect(result.message).toBeNull();
      expect(result.remainingMeters).toBe(0);
    });
  });
});
