import type { TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import type { Channel } from '../channels/entities/channel.entity';
import {
  cleanVideos,
  createChannel,
  createFeatureTestModule,
  createReadyVideo,
} from '../test/videos';
import { VideoPlaybackService } from './video-playback.service';
import { VideosModule } from './videos.module';

describe('VideoPlaybackService (integration)', () => {
  let module: TestingModule;
  let service: VideoPlaybackService;
  let channel: Channel;

  beforeAll(async () => {
    module = await createFeatureTestModule(VideosModule);
    service = module.get(VideoPlaybackService);
  });

  beforeEach(async () => {
    await cleanVideos(module);
    channel = await createChannel(module.get(DataSource));
  });

  afterAll(async () => {
    await cleanVideos(module);
    await module.close();
  });

  describe('getDetails', () => {
    it('should return the video with its channel', async () => {
      const { video } = await createReadyVideo(module, channel);

      const details = await service.getDetails(video.public_id);

      expect(details).toEqual({
        public_id: video.public_id,
        title: video.title,
        duration_seconds: video.duration_seconds,
        width: video.width,
        height: video.height,
        file_size: video.file_size,
        thumbnail_url: expect.any(String) as string,
        channel: { name: channel.name, nickname: channel.nickname },
        created_at: video.created_at,
      });
    });

    it('should sign the thumbnail URL for one hour', async () => {
      const { video, thumbnail } = await createReadyVideo(module, channel);

      const { thumbnail_url } = await service.getDetails(video.public_id);

      expect(new URL(thumbnail_url).searchParams.get('X-Amz-Expires')).toBe(
        '3600',
      );
      const res = await fetch(thumbnail_url);
      expect(res.headers.get('content-type')).toBe('image/jpeg');
      expect(Buffer.from(await res.arrayBuffer())).toEqual(thumbnail);
    });
  });

  describe('getStreamUrl', () => {
    it('should sign a URL that serves part of the file', async () => {
      const { video, content } = await createReadyVideo(module, channel);

      const url = await service.getStreamUrl(video.public_id);

      const res = await fetch(url, { headers: { Range: 'bytes=1000-1999' } });
      expect(res.status).toBe(206);
      expect(res.headers.get('content-type')).toBe(video.content_type);
      expect(Buffer.from(await res.arrayBuffer())).toEqual(
        content.subarray(1000, 2000),
      );
    });
  });

  describe('getDownloadUrl', () => {
    it('should sign a URL that downloads the original file with its name', async () => {
      const { video, content } = await createReadyVideo(module, channel, {
        file_name: 'férias 2026.mp4',
      });

      const url = await service.getDownloadUrl(video.public_id);

      const res = await fetch(url);
      expect(res.headers.get('content-disposition')).toContain(
        encodeURIComponent(video.file_name),
      );
      expect(Buffer.from(await res.arrayBuffer())).toEqual(content);
    });
  });
});
