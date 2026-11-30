export const ALLOWED_MEDIA_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export type AllowedMediaMimeType = (typeof ALLOWED_MEDIA_MIME_TYPES)[number];

export const ALLOWED_SHARP_FORMATS = ['jpeg', 'png', 'webp'] as const;

export const MAX_MEDIA_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_AVATAR_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMAGE_INPUT_PIXELS = 40_000_000; // 40 MP (prevenção contra decompression bomb)

export const PRESIGNED_PUT_TTL_SECONDS = 300; // 5 minutos
export const PRESIGNED_GET_TTL_SECONDS = 900; // 15 minutos
