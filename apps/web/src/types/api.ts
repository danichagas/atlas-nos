export type MemoryType = 'MEMORY' | 'CAPSULE';
export type MediaStatus = 'PENDING' | 'PROCESSED' | 'FAILED';
export type AllowedMediaMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface UserProfile {
  id: string;
  name: string;
  nickname: string | null;
  email: string;
  avatarUrl: string | null;
  coupleId: string | null;
  createdAt: string;
}

export interface AuthResponse {
  accessToken: string;
  user: UserProfile;
}

export interface CoupleMember {
  id: string;
  name: string;
  nickname: string | null;
  email: string;
  avatarUrl: string | null;
  createdAt: string;
}

export interface CoupleResponse {
  id: string;
  name: string;
  anniversaryDate: string | null;
  inviteCode: string;
  createdAt: string;
  members: CoupleMember[];
}

export interface CoupleStats {
  totalMemories: number;
  lockedCapsules: number;
  unlockedCapsules: number;
}

export interface CoupleMeResponse extends CoupleResponse {
  stats: CoupleStats;
}

export interface MemoryMediaItem {
  id: string;
  mimeType: string;
  status: MediaStatus;
  originalUrl: string;
  thumbnailUrl: string | null;
  positionX?: number;
  positionY?: number;
  zoom?: number;
}

export interface MemoryAuthor {
  id: string;
  name: string;
  nickname: string | null;
  avatarUrl: string | null;
}

export interface MemoryItem {
  id: string;
  type: MemoryType;
  title: string;
  content: string | null;
  lat: number;
  lng: number;
  coupleId?: string;
  authorId?: string;
  author?: MemoryAuthor;
  placeName?: string | null;
  memoryDate?: string;
  unlockAt: string | null;
  unlockRadiusMeters: number | null;
  isUnlocked: boolean;
  unlockedAt?: string | null;
  createdAt?: string;
  media: MemoryMediaItem[];
}

export interface PresignedUrlResponse {
  uploadUrl: string;
  fileKey: string;
  expiresIn: number;
}

export interface CreateMemoryPayload {
  title: string;
  content: string;
  type: MemoryType;
  lat: number;
  lng: number;
  placeName?: string;
  memoryDate: string;
  unlockAt?: string;
  unlockRadiusMeters?: number;
  media?: Array<{
    fileKey: string;
    mimeType: AllowedMediaMimeType;
    positionX?: number;
    positionY?: number;
    zoom?: number;
  }>;
}

export interface UpdateMemoryPayload {
  title?: string;
  content?: string;
  lat?: number;
  lng?: number;
  placeName?: string | null;
  memoryDate?: string;
  unlockAt?: string | null;
  unlockRadiusMeters?: number | null;
  media?: Array<{
    id?: string;
    fileKey?: string;
    mimeType?: AllowedMediaMimeType;
    positionX?: number;
    positionY?: number;
    zoom?: number;
  }>;
  removeMedia?: boolean;
}

export interface AttemptUnlockPayload {
  currentLat: number;
  currentLng: number;
}
