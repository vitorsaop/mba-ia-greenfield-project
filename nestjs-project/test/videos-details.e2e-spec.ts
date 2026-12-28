import request from 'supertest';
import { DataSource } from 'typeorm';
import type { Channel } from '../src/channels/entities/channel.entity';
import {
  createChannel,
  createReadyVideo,
  createVideo,
} from '../src/test/videos';
import type { VideoDetailsDto } from '../src/videos/dto/video-details.dto';
import { VideoStatus } from '../src/videos/entities/video.entity';
import {
  closeTestApp,
  createTestApp,
  resetTestApp,
  type TestApp,
} from './support/test-app';

describe('videos-details', () => {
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

  const getDetails = (publicId: string) =>
    request(app.getHttpServer()).get(`/videos/${publicId}`);

  // 1. Consultar um vídeo pronto

  it('should return the video, the channel and a thumbnail that opens without a token', async () => {
    const { video, thumbnail } = await createReadyVideo(app, channel);

    const res = await getDetails(video.public_id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      title: video.title,
      duration_seconds: video.duration_seconds,
      width: video.width,
      height: video.height,
      file_size: video.file_size,
      channel: { name: channel.name, nickname: channel.nickname },
    });
    const { thumbnail_url } = res.body as VideoDetailsDto;
    const image = await fetch(thumbnail_url);
    expect(image.status).toBe(200);
    expect(Buffer.from(await image.arrayBuffer())).toEqual(thumbnail);
  });

  it('should not expose internal data', async () => {
    const { video } = await createReadyVideo(app, channel);

    const res = await getDetails(video.public_id);

    const details = res.body as VideoDetailsDto;
    expect(Object.keys(details).sort()).toEqual([
      'channel',
      'created_at',
      'duration_seconds',
      'file_size',
      'height',
      'public_id',
      'thumbnail_url',
      'title',
      'width',
    ]);
    expect(Object.keys(details.channel).sort()).toEqual(['name', 'nickname']);
  });

  // 2. Recusar vídeo indisponível

  it.each([VideoStatus.DRAFT, VideoStatus.PROCESSING, VideoStatus.FAILED])(
    'should refuse a %s video',
    async (status) => {
      const { public_id } = await createVideo(app.get(DataSource), channel, {
        status,
        upload_id: null,
      });

      const res = await getDetails(public_id);

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ error: 'VIDEO_NOT_READY' });
    },
  );

  it('should return 404 for a video that does not exist', async () => {
    const res = await getDetails('AAAAAAAAAAA');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ error: 'VIDEO_NOT_FOUND' });
  });
});
