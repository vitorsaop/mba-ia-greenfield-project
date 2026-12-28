import { randomBytes } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { ObjectStorage } from '../storage/object-storage';
import { generateVideo } from '../test/media';
import { listKeys } from '../test/storage';
import {
  cleanVideos,
  createChannel,
  createFeatureTestModule,
  createVideo,
} from '../test/videos';
import {
  type Video,
  VideoFailureReason,
  VideoStatus,
} from '../videos/entities/video.entity';
import { VideosRepository } from '../videos/videos.repository';
import { VideoProcessingModule } from './video-processing.module';
import { VideoProcessingService } from './video-processing.service';

describe('VideoProcessingService (integration)', () => {
  let module: TestingModule;
  let service: VideoProcessingService;
  let repository: VideosRepository;
  let storage: ObjectStorage;

  beforeAll(async () => {
    module = await createFeatureTestModule(VideoProcessingModule);
    service = module.get(VideoProcessingService);
    repository = module.get(VideosRepository, { strict: false });
    storage = module.get(ObjectStorage, { strict: false });
  });

  beforeEach(async () => {
    await cleanVideos(module);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await cleanVideos(module);
    await module.close();
  });

  async function saveVideo(
    content: Buffer,
    status = VideoStatus.PROCESSING,
  ): Promise<Video> {
    const dataSource = module.get(DataSource);
    const video = await createVideo(
      dataSource,
      await createChannel(dataSource),
      { status, upload_id: null },
    );
    await storage.put(video.video_key, content, video.content_type);
    return video;
  }

  it('should make a valid video ready, with metadata and thumbnail', async () => {
    const { id } = await saveVideo(
      await generateVideo({ width: 640, height: 360, seconds: 2 }),
    );

    await service.process(id);

    const video = await repository.findById(id);
    expect(video).toMatchObject({
      status: VideoStatus.READY,
      failure_reason: null,
      width: 640,
      height: 360,
      video_codec: 'h264',
      audio_codec: 'aac',
      thumbnail_key: `videos/${id}/thumbnail.jpg`,
    });
    expect(video?.duration_seconds).toBeCloseTo(2, 1);
    expect(await storage.getSize(video!.thumbnail_key!)).toBeGreaterThan(0);
  });

  it('should fail a corrupted file', async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const { id } = await saveVideo(randomBytes(10_000));

    await service.process(id);

    expect(await repository.findById(id)).toMatchObject({
      status: VideoStatus.FAILED,
      failure_reason: VideoFailureReason.INVALID_MEDIA,
      thumbnail_key: null,
    });
  });

  it('should keep a single thumbnail when the same job runs twice at the same time', async () => {
    const { id, video_key } = await saveVideo(await generateVideo());

    await Promise.all([service.process(id), service.process(id)]);
    await service.process(id);

    expect((await repository.findById(id))?.status).toBe(VideoStatus.READY);
    expect(await listKeys(module, `videos/${id}/`)).toEqual([
      video_key,
      `videos/${id}/thumbnail.jpg`,
    ]);
  });

  it('should keep the video in processing after a temporary failure', async () => {
    const { id } = await saveVideo(await generateVideo());
    jest.spyOn(storage, 'put').mockRejectedValueOnce(new Error('storage down'));

    await expect(service.process(id)).rejects.toThrow('storage down');
    expect((await repository.findById(id))?.status).toBe(
      VideoStatus.PROCESSING,
    );

    await service.process(id);
    expect((await repository.findById(id))?.status).toBe(VideoStatus.READY);
  });

  it('should not fail a video that is already ready', async () => {
    const { id } = await saveVideo(Buffer.from('video'), VideoStatus.READY);

    await service.markAsFailed(id);

    expect(await repository.findById(id)).toMatchObject({
      status: VideoStatus.READY,
      failure_reason: null,
    });
  });
});
