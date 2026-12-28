const MIB = 1024 ** 2;
const GIB = 1024 ** 3;

export const MAX_FILE_SIZE = 10 * GIB;
export const PART_SIZE = 64 * MIB;
export const MAX_PART_URLS_PER_REQUEST = 50;
export const PART_URL_EXPIRES_IN_SECONDS = 60 * 60;
export const THUMBNAIL_URL_EXPIRES_IN_SECONDS = 60 * 60;
export const STREAM_URL_EXPIRES_IN_SECONDS = 4 * 60 * 60;
export const DOWNLOAD_URL_EXPIRES_IN_SECONDS = 60 * 60;

/** Limite por rota e por IP, no lugar do limite padrão da API. */
export const VIDEO_THROTTLE = {
  default: { limit: 120, ttl: 60_000 },
} as const;
