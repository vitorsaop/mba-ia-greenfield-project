import request from 'supertest';
import { DataSource } from 'typeorm';
import type { Channel } from '../src/channels/entities/channel.entity';
import {
  createChannel,
  createReadyVideo,
  createVideo,
} from '../src/test/videos';
import { VideoStatus } from '../src/videos/entities/video.entity';
import {
  closeTestApp,
  createTestApp,
  resetTestApp,
  type TestApp,
} from './support/test-app';

describe('videos-stream', () => {
  let app: TestApp;
  let channel: Channel;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetTestApp(app);
    channel = await createChannel(app.get(DataSource));
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  const getStream = (publicId: string) =>
    request(app.getHttpServer()).get(`/videos/${publicId}/stream`);

  // 1. Assistir a um vídeo pronto

  it('should redirect to the storage, without a token and without caching', async () => {
    const { video } = await createReadyVideo(app, channel);

    const res = await getStream(video.public_id);

    expect(res.status).toBe(302);
    expect(res.headers['cache-control']).toBe('no-store');
    const location = new URL(res.headers.location);
    expect(location.origin).toBe(
      new URL(process.env.S3_PUBLIC_ENDPOINT!).origin,
    );
    expect(location.searchParams.get('X-Amz-Expires')).toBe('14400');
  });

  it('should serve only the requested part of the file', async () => {
    const { video, content } = await createReadyVideo(app, channel);
    const { headers } = await getStream(video.public_id);

    const res = await fetch(headers.location, {
      headers: { Range: 'bytes=0-1023' },
    });

    expect(res.status).toBe(206);
    expect(Buffer.from(await res.arrayBuffer())).toEqual(
      content.subarray(0, 1024),
    );
  });

  // 2. Recusar vídeo indisponível

  it.each([VideoStatus.DRAFT, VideoStatus.PROCESSING, VideoStatus.FAILED])(
    'should refuse a %s video',
    async (status) => {
      const { public_id } = await createVideo(app.get(DataSource), channel, {
        status,
        upload_id: null,
      });

      const res = await getStream(public_id);

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ error: 'VIDEO_NOT_READY' });
      expect(res.headers).not.toHaveProperty('location');
    },
  );

  it('should return 404 for a video that does not exist', async () => {
    const res = await getStream('AAAAAAAAAAA');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ error: 'VIDEO_NOT_FOUND' });
  });
});
