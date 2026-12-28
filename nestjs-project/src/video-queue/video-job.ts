import { isUUID } from 'class-validator';

export interface VideoJob {
  videoId: string;
}

export class InvalidVideoJobError extends Error {
  constructor() {
    super('Invalid video job payload');
    this.name = 'InvalidVideoJobError';
  }
}

export function serializeVideoJob({ videoId }: VideoJob): string {
  return JSON.stringify({ videoId });
}

export function parseVideoJob(body: string | undefined): VideoJob {
  const payload = parseJson(body);
  if (!isVideoJob(payload)) {
    throw new InvalidVideoJobError();
  }
  return { videoId: payload.videoId };
}

function parseJson(body: string | undefined): unknown {
  try {
    return JSON.parse(body ?? '');
  } catch {
    throw new InvalidVideoJobError();
  }
}

function isVideoJob(payload: unknown): payload is VideoJob {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    'videoId' in payload &&
    isUUID(payload.videoId)
  );
}
