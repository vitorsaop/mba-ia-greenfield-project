export interface MediaMetadata {
  /** Nulo quando o arquivo não informa a duração. */
  durationSeconds: number | null;
  width: number;
  height: number;
  videoCodec: string | null;
  audioCodec: string | null;
  containerFormat: string | null;
  bitRate: number | null;
}

/** O arquivo não é um vídeo aceito. Tentar de novo não muda o resultado. */
export class InvalidMediaError extends Error {
  constructor(reason: string, options?: ErrorOptions) {
    super(`Invalid media: ${reason}`, options);
    this.name = 'InvalidMediaError';
  }
}

export abstract class MediaProcessor {
  abstract readMetadata(url: string): Promise<MediaMetadata>;

  /** JPEG do frame em `atSecond`, ou do primeiro se não houver nenhum ali. */
  abstract captureFrame(url: string, atSecond: number): Promise<Buffer>;
}
