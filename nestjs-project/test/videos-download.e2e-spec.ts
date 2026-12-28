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

describe('videos-download', () => {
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

  const getDownload = (publicId: string) =>
    request(app.getHttpServer()).get(`/videos/${publicId}/download`);

  // 1. Baixar um vídeo pronto

  it('should download with the original name, without a token', async () => {
    const { video } = await createReadyVideo(app, channel, {
      file_name: 'férias 2026.mp4',
    });

    const res = await getDownload(video.public_id);

    expect(res.status).toBe(302);
    expect(res.headers['cache-control']).toBe('no-store');
    const { location } = res.headers;
    expect(new URL(location).searchParams.get('X-Amz-Expires')).toBe('3600');
    const file = await fetch(location);
    expect(file.status).toBe(200);
    const [type, ...params] = file.headers
      .get('content-disposition')!
      .split('; ');
    const encodedName = params
      .find((param) => param.startsWith("filename*=UTF-8''"))!
      .replace("filename*=UTF-8''", '');
    expect(type).toBe('attachment');
    expect(decodeURIComponent(encodedName)).toBe(video.file_name);
  });

  it('should download the same content that was sent', async () => {
    const { video, content } = await createReadyVideo(app, channel);
    const { headers } = await getDownload(video.public_id);

    const file = await fetch(headers.location);

    expect(Buffer.from(await file.arrayBuffer())).toEqual(content);
  });

  // 2. Recusar vídeo indisponível

  it.each([VideoStatus.DRAFT, VideoStatus.PROCESSING, VideoStatus.FAILED])(
    'should refuse a %s video',
    async (status) => {
      const { public_id } = await createVideo(app.get(DataSource), channel, {
        status,
        upload_id: null,
      });

      const res = await getDownload(public_id);

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ error: 'VIDEO_NOT_READY' });
      expect(res.headers).not.toHaveProperty('location');
    },
  );

  it('should return 404 for a video that does not exist', async () => {
    const res = await getDownload('AAAAAAAAAAA');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ error: 'VIDEO_NOT_FOUND' });
  });
});
