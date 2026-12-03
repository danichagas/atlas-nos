import { type MediaStatus, MemoryType } from '../generated/prisma/enums.js';
import type {
  MemoryAuthorResponseDto,
  MemoryItemResponseDto,
  MemoryMediaItemResponseDto,
} from './dto/memory-response.dto.js';

export interface RawMediaRecord {
  id: string;
  memoryId: string;
  originalKey: string;
  thumbnailKey: string | null;
  mimeType: string;
  positionX?: number;
  positionY?: number;
  zoom?: number;
  status: MediaStatus;
  createdAt: Date;
}

export interface RawMemoryRecord {
  id: string;
  coupleId: string;
  authorId: string;
  author?: MemoryAuthorResponseDto;
  title: string;
  content: string;
  type: MemoryType;
  lat: number;
  lng: number;
  placeName: string | null;
  memoryDate: Date;
  unlockAt: Date | null;
  unlockRadiusMeters: number | null;
  isUnlocked: boolean;
  unlockedAt: Date | null;
  createdAt: Date;
  media: RawMediaRecord[];
}

export interface LockedCapsuleResponse {
  id: string;
  type: typeof MemoryType.CAPSULE;
  title: string;
  content: null;
  lat: number;
  lng: number;
  unlockAt: Date | null;
  unlockRadiusMeters: number | null;
  isUnlocked: false;
  media: [];
}

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

/**
 * REGRA CRÍTICA DE SEGURANÇA:
 * Enquanto `type === 'CAPSULE'` e `isUnlocked === false`, NUNCA expõe `content`
 * nem `media` (nem assina URLs do MinIO), retornando exclusivamente os metadados
 * públicos de bloqueio com `content: null` e `media: []`.
 */
export async function serializeMemoryForClient(
  record: RawMemoryRecord,
  resolveMediaUrls: (media: RawMediaRecord[]) => Promise<MemoryMediaItemResponseDto[]>,
): Promise<MemoryItemResponseDto | LockedCapsuleResponse> {
  if (record.type === MemoryType.CAPSULE && !record.isUnlocked) {
    return {
      id: record.id,
      type: MemoryType.CAPSULE,
      title: record.title,
      content: null,
      lat: Number(record.lat),
      lng: Number(record.lng),
      unlockAt: record.unlockAt,
      unlockRadiusMeters: record.unlockRadiusMeters,
      isUnlocked: false,
      media: [],
    };
  }

  const media = await resolveMediaUrls(record.media);

  return {
    id: record.id,
    coupleId: record.coupleId,
    authorId: record.authorId,
    ...(record.author !== undefined ? { author: record.author } : {}),
    type: record.type,
    title: record.title,
    content: record.content,
    lat: Number(record.lat),
    lng: Number(record.lng),
    placeName: record.placeName,
    memoryDate: record.memoryDate,
    unlockAt: record.unlockAt,
    unlockRadiusMeters: record.unlockRadiusMeters,
    isUnlocked: record.isUnlocked,
    unlockedAt: record.unlockedAt,
    createdAt: record.createdAt,
    media,
  };
}

export interface CapsuleUnlockCheckInput {
  unlockAt: Date | null;
  unlockRadiusMeters: number | null;
  withinRadius: boolean;
  distanceMeters: number;
  now?: Date;
}

export interface CapsuleUnlockEvaluation {
  canUnlock: boolean;
  message: string | null;
  reasons: string[];
  remainingMeters: number | null;
  distanceMeters: number;
}

function formatRemainingTimeMessage(remainingMs: number): string {
  if (remainingMs >= MS_PER_DAY) {
    const days = Math.ceil(remainingMs / MS_PER_DAY);
    return `Disponível em ${days} ${days === 1 ? 'dia' : 'dias'}`;
  }
  if (remainingMs >= MS_PER_HOUR) {
    const hours = Math.ceil(remainingMs / MS_PER_HOUR);
    return `Disponível em ${hours} ${hours === 1 ? 'hora' : 'horas'}`;
  }
  const minutes = Math.max(1, Math.ceil(remainingMs / MS_PER_MINUTE));
  return `Disponível em ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`;
}

/**
 * Avalia se uma cápsula do tempo pode ser aberta considerando data (`unlockAt`)
 * e proximidade geográfica PostGIS (`withinRadius` / `distanceMeters`).
 */
export function evaluateCapsuleUnlock(input: CapsuleUnlockCheckInput): CapsuleUnlockEvaluation {
  const now = input.now ?? new Date();
  const reasons: string[] = [];
  let remainingMeters: number | null = null;

  if (input.unlockAt !== null) {
    const remainingMs = input.unlockAt.getTime() - now.getTime();
    if (remainingMs > 0) {
      reasons.push(formatRemainingTimeMessage(remainingMs));
    }
  }

  if (input.unlockRadiusMeters !== null && !input.withinRadius) {
    remainingMeters = Math.max(1, Math.ceil(input.distanceMeters - input.unlockRadiusMeters));
    reasons.push(`Faltam ${remainingMeters} ${remainingMeters === 1 ? 'metro' : 'metros'} para chegar ao local`);
  }

  if (reasons.length > 0) {
    return {
      canUnlock: false,
      message: reasons.join(' e '),
      reasons,
      remainingMeters,
      distanceMeters: Math.round(input.distanceMeters),
    };
  }

  return {
    canUnlock: true,
    message: null,
    reasons: [],
    remainingMeters: 0,
    distanceMeters: Math.round(input.distanceMeters),
  };
}
