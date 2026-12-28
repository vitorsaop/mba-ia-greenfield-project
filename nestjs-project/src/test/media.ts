import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** Gera um arquivo com o FFmpeg, a partir dos argumentos de entrada e saída. */
export async function generateMedia(
  args: string[],
): Promise<Buffer<ArrayBuffer>> {
  return withTemporaryFile(async (file) => {
    await execFileAsync('ffmpeg', ['-nostdin', '-v', 'error', ...args, file]);
    return readFile(file);
  });
}

export async function readImageSize(
  image: Buffer,
): Promise<{ width: number; height: number }> {
  return withTemporaryFile(async (file) => {
    await writeFile(file, image);
    const { stdout } = await execFileAsync('ffprobe', [
      ...['-v', 'error', '-show_entries', 'stream=width,height'],
      ...['-of', 'csv=p=0', file],
    ]);
    const [width, height] = stdout.trim().split(',').map(Number);
    return { width, height };
  });
}

async function withTemporaryFile<T>(
  use: (file: string) => Promise<T>,
): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), 'media-'));
  try {
    return await use(join(directory, 'file'));
  } finally {
    await rm(directory, { recursive: true });
  }
}

interface TestVideoOptions {
  width?: number;
  height?: number;
  seconds?: number;
}

/** MP4 em H.264 com áudio AAC. */
export async function generateVideo({
  width = 320,
  height = 240,
  seconds = 1,
}: TestVideoOptions = {}): Promise<Buffer> {
  return generateMedia([
    ...videoInput(`size=${width}x${height}:rate=10:duration=${seconds}`),
    ...audioInput(seconds),
    ...['-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac'],
    ...['-f', 'mp4'],
  ]);
}

/** MP4 de 2 s com cerca de 84 MiB: ruído gravado sem compressão com perda. */
export async function generateLargeVideo(): Promise<Buffer<ArrayBuffer>> {
  return generateMedia([
    ...videoInput('size=1920x1080:rate=10:duration=2'),
    ...audioInput(2),
    ...['-vf', 'noise=alls=100:allf=t'],
    ...['-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0', '-c:a', 'aac'],
    ...['-f', 'mp4'],
  ]);
}

export async function generateAudio(): Promise<Buffer> {
  return generateMedia([...audioInput(1), '-c:a', 'aac', '-f', 'ipod']);
}

export const videoInput = (options: string): string[] => [
  ...['-f', 'lavfi'],
  ...['-i', `testsrc2=${options}`],
];

const audioInput = (seconds: number): string[] => [
  ...['-f', 'lavfi'],
  ...['-i', `sine=duration=${seconds}`],
];
