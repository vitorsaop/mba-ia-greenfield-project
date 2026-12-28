import { Injectable } from '@nestjs/common';
import { parseProbeOutput, PROBE_ENTRIES } from './ffprobe-output.util';
import {
  InvalidMediaError,
  type MediaMetadata,
  MediaProcessor,
} from './media-processor';
import {
  ProcessFailedError,
  type ProcessOutput,
  runProcess,
} from './run-process.util';

const FFPROBE_TIMEOUT_MS = 60_000;
const FFMPEG_TIMEOUT_MS = 120_000;
const MAX_THUMBNAIL_WIDTH = 1280;

const ACCEPTED_FORMATS = [
  'mov', // MP4 e MOV
  'matroska', // MKV e WebM
  'avi',
  'mpeg',
  'mpegts',
  'mpegvideo',
  'flv',
  'asf',
  'ogg',
].join(',');

// Sem estes limites, uma playlist enviada como vídeo faria o worker acessar
// os endereços citados nela, inclusive os da rede interna.
const INPUT_RESTRICTIONS = [
  '-protocol_whitelist',
  'http,https,tcp,tls',
  '-format_whitelist',
  ACCEPTED_FORMATS,
];

const INVALID_MEDIA_OUTPUT =
  /Invalid data found when processing input|Format not on whitelist/;
// Quando a conexão com o storage cai no meio da leitura, o arquivo parece
// corrompido, mas a próxima tentativa pode funcionar.
const INTERRUPTED_READ_OUTPUT = /Stream ends prematurely/;

@Injectable()
export class FfmpegMediaProcessor extends MediaProcessor {
  async readMetadata(url: string): Promise<MediaMetadata> {
    const { stdout } = await this.runTool(
      'ffprobe',
      [
        ...['-v', 'error'],
        ...INPUT_RESTRICTIONS,
        ...['-show_entries', PROBE_ENTRIES],
        ...['-of', 'json'],
        url,
      ],
      FFPROBE_TIMEOUT_MS,
    );
    return parseProbeOutput(stdout.toString());
  }

  async captureFrame(url: string, atSecond: number): Promise<Buffer> {
    for (const second of new Set([atSecond, 0])) {
      const frame = await this.extractJpeg(url, second);
      if (frame.length > 0) {
        return frame;
      }
    }
    throw new InvalidMediaError('no frame could be decoded');
  }

  /** Devolve um buffer vazio quando não há frame a partir de `second`. */
  private async extractJpeg(url: string, second: number): Promise<Buffer> {
    const { stdout } = await this.runTool(
      'ffmpeg',
      [
        '-nostdin',
        ...['-v', 'error'],
        ...INPUT_RESTRICTIONS,
        ...['-ss', second.toFixed(3)],
        ...['-i', url],
        // V maiúsculo: ignora capas de álbum.
        ...['-map', '0:V:0'],
        ...['-frames:v', '1'],
        ...['-vf', `scale=w='min(${MAX_THUMBNAIL_WIDTH},iw)':h=-2`],
        ...['-c:v', 'mjpeg'],
        ...['-f', 'image2pipe'],
        'pipe:1',
      ],
      FFMPEG_TIMEOUT_MS,
    );
    return stdout;
  }

  private async runTool(
    command: string,
    args: string[],
    timeoutMs: number,
  ): Promise<ProcessOutput> {
    try {
      const output = await runProcess(command, args, timeoutMs);
      if (INTERRUPTED_READ_OUTPUT.test(output.stderr)) {
        throw new ProcessFailedError(command, output.stderr);
      }
      return output;
    } catch (error) {
      if (error instanceof ProcessFailedError && isInvalidMedia(error.output)) {
        throw new InvalidMediaError('unreadable or unsupported file', {
          cause: error,
        });
      }
      throw error;
    }
  }
}

function isInvalidMedia(output: string): boolean {
  return (
    INVALID_MEDIA_OUTPUT.test(output) && !INTERRUPTED_READ_OUTPUT.test(output)
  );
}
