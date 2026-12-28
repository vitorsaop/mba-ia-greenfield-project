import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { TestingModule } from '@nestjs/testing';
import { ObjectStorage } from '../storage/object-storage';
import {
  generateAudio,
  generateMedia,
  generateVideo,
  readImageSize,
  videoInput,
} from '../test/media';
import { createStorageTestModule, deleteObject } from '../test/storage';
import { FfmpegMediaProcessor } from './ffmpeg-media-processor';
import { InvalidMediaError } from './media-processor';

const URL_TTL_SECONDS = 60;
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);

describe('FfmpegMediaProcessor (integration)', () => {
  const processor = new FfmpegMediaProcessor();
  const storedKeys: string[] = [];
  const servers: Server[] = [];
  let module: TestingModule;

  beforeAll(async () => {
    module = await createStorageTestModule();
  });

  afterEach(async () => {
    for (const key of storedKeys.splice(0)) {
      await deleteObject(module, key);
    }
    for (const server of servers.splice(0)) {
      server.closeAllConnections();
      server.close();
    }
  });

  afterAll(async () => {
    await module.close();
  });

  /** Guarda o arquivo no storage e devolve a URL que o worker usaria. */
  async function store(content: Buffer): Promise<string> {
    const key = `tests/${randomUUID()}`;
    const storage = module.get(ObjectStorage);
    await storage.put(key, content, 'video/mp4');
    storedKeys.push(key);
    return storage.signInternalUrl(key, URL_TTL_SECONDS);
  }

  async function listen(handler: RequestListener): Promise<string> {
    const server = createServer(handler);
    servers.push(server);
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  describe('readMetadata', () => {
    it('should read the metadata of a video with audio', async () => {
      const url = await store(
        await generateVideo({ width: 1920, height: 1080, seconds: 5 }),
      );

      const metadata = await processor.readMetadata(url);

      expect(metadata).toMatchObject({
        width: 1920,
        height: 1080,
        videoCodec: 'h264',
        audioCodec: 'aac',
        containerFormat: expect.stringContaining('mp4') as string,
        bitRate: expect.any(Number) as number,
      });
      expect(metadata.durationSeconds).toBeCloseTo(5, 1);
    });

    it.each([
      ['matroska', 'libx264'],
      ['webm', 'libvpx'],
      ['avi', 'mpeg4'],
      ['mpeg', 'mpeg2video'],
      ['mpegts', 'mpeg2video'],
      ['flv', 'flv'],
      ['asf', 'msmpeg4'],
      ['ogg', 'libtheora'],
    ])('should accept the %s format', async (format, codec) => {
      const url = await store(
        await generateMedia([
          ...videoInput('size=320x240:rate=25:duration=1'),
          ...['-c:v', codec, '-f', format],
        ]),
      );

      expect(await processor.readMetadata(url)).toMatchObject({
        width: 320,
        height: 240,
        audioCodec: null,
      });
    });

    it('should refuse a file with only audio', async () => {
      const url = await store(await generateAudio());

      await expect(processor.readMetadata(url)).rejects.toThrow(
        InvalidMediaError,
      );
    });

    it('should refuse random bytes', async () => {
      const url = await store(randomBytes(50_000));

      await expect(processor.readMetadata(url)).rejects.toThrow(
        InvalidMediaError,
      );
    });

    it('should refuse an MP4 cut before its index', async () => {
      const video = await generateVideo({ seconds: 5 });
      const url = await store(video.subarray(0, video.length / 2));

      await expect(processor.readMetadata(url)).rejects.toThrow(
        InvalidMediaError,
      );
    });

    it('should refuse a playlist without requesting the address in it', async () => {
      const requests: (string | undefined)[] = [];
      const target = await listen((request, response) => {
        requests.push(request.url);
        response.end();
      });
      const playlist = [
        '#EXTM3U',
        '#EXT-X-TARGETDURATION:1',
        '#EXTINF:1,',
        `${target}/internal.ts`,
        '#EXT-X-ENDLIST',
        '',
      ].join('\n');
      const url = await store(Buffer.from(playlist));

      await expect(processor.readMetadata(url)).rejects.toThrow(
        InvalidMediaError,
      );
      await expect(processor.captureFrame(url, 0)).rejects.toThrow(
        InvalidMediaError,
      );
      expect(requests).toEqual([]);
    });

    it('should not blame the file when the storage is unreachable', async () => {
      const failure = processor.readMetadata('http://storage:1/video');

      await expect(failure).rejects.toThrow();
      await expect(failure).rejects.not.toBeInstanceOf(InvalidMediaError);
    });

    it('should not blame the file when the connection drops', async () => {
      const video = await generateVideo();
      const url = await listen((_request, response) => {
        response.writeHead(200, { 'Content-Length': video.length });
        response.write(video.subarray(0, 1000), () => response.destroy());
      });

      const failure = processor.readMetadata(url);

      await expect(failure).rejects.toThrow();
      await expect(failure).rejects.not.toBeInstanceOf(InvalidMediaError);
    });
  });

  describe('captureFrame', () => {
    it.each([
      [1920, 1080, 1280, 720],
      [320, 240, 320, 240],
    ])(
      'should turn a %dx%d video into a %dx%d JPEG',
      async (width, height, thumbnailWidth, thumbnailHeight) => {
        const url = await store(await generateVideo({ width, height }));

        const thumbnail = await processor.captureFrame(url, 0.5);

        expect(thumbnail.subarray(0, 3)).toEqual(JPEG_SIGNATURE);
        expect(await readImageSize(thumbnail)).toEqual({
          width: thumbnailWidth,
          height: thumbnailHeight,
        });
      },
    );

    it('should use the first frame when there is none at the given second', async () => {
      const url = await store(await generateVideo({ seconds: 1 }));

      const thumbnail = await processor.captureFrame(url, 60);

      expect(thumbnail).toEqual(await processor.captureFrame(url, 0));
    });
  });
});
