export const ALLOWED_MEDIA_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export type AllowedMediaMimeType = (typeof ALLOWED_MEDIA_MIME_TYPES)[number];

export const PRESIGNED_PUT_TTL_SECONDS = 300; // 5 minutos
export const PRESIGNED_GET_TTL_SECONDS = 900; // 15 minutos
