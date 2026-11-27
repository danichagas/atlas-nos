export const MEDIA_DLX_EXCHANGE = 'media.dlx';
export const MEDIA_PROCESS_QUEUE = 'media.process';
export const MEDIA_PROCESS_DLQ = 'media.process.dlq';

export const MAX_MEDIA_PROCESS_RETRIES = 2;
export const THUMBNAIL_WIDTH_PX = 400;
export const THUMBNAIL_WEBP_QUALITY = 80;

export interface MediaProcessJobPayload {
  mediaId: string;
  originalKey: string;
}
