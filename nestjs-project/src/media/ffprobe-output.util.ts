import { InvalidMediaError, type MediaMetadata } from './media-processor';

interface ProbeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  disposition?: { attached_pic?: number };
}

interface ProbeOutput {
  streams?: ProbeStream[];
  format?: { format_name?: string; duration?: string; bit_rate?: string };
}

/** Campos do ffprobe usados por `parseProbeOutput`. */
export const PROBE_ENTRIES = [
  'format=format_name,duration,bit_rate',
  'stream=codec_type,codec_name,width,height',
  'stream_disposition=attached_pic',
].join(':');

export function parseProbeOutput(json: string): MediaMetadata {
  const { streams = [], format = {} } = JSON.parse(json) as ProbeOutput;
  const video = streams.find(isVideo);
  if (!video?.width || !video.height) {
    throw new InvalidMediaError('no video stream');
  }
  const audio = streams.find(({ codec_type }) => codec_type === 'audio');
  return {
    durationSeconds: toNumber(format.duration),
    width: video.width,
    height: video.height,
    videoCodec: video.codec_name ?? null,
    audioCodec: audio?.codec_name ?? null,
    containerFormat: format.format_name ?? null,
    bitRate: toNumber(format.bit_rate),
  };
}

/** Capas de álbum também são trilhas de vídeo, mas não têm o que assistir. */
function isVideo({ codec_type, disposition }: ProbeStream): boolean {
  return codec_type === 'video' && disposition?.attached_pic !== 1;
}

function toNumber(value: string | undefined): number | null {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
