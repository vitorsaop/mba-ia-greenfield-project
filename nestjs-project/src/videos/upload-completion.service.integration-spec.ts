import { Logger } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import type { Channel } from '../channels/entities/channel.entity';
import { ProcessingQueueUnavailableException } from '../common/exceptions/domain.exception';
import { ObjectStorage } from '../storage/object-storage';
import { purgeVideoQueues, receiveMessageBodies } from '../test/video-queue';
import {
  cleanVideos,
  createChannel,
  createFeatureTestModule,
  createVideo,
} from '../test/videos';
import { VideoJobPublisher } from '../video-queue/video-job-publisher';
import { type Video, VideoStatus } from './entities/video.entity';
import { UploadCompletionService } from './upload-completion.service';
import { VideoUploadService } from './video-upload.service';
import { VideosModule } from './videos.module';
import { VideosRepository } from './videos.repository';

const FILE_SIZE = 1024;

describe('UploadCompletionService (integration)', () => {
  let module: TestingModule;
  let service: UploadCompletionService;
  let repository: VideosRepository;
  let channel: Channel;

  beforeAll(async () => {
    module = await createFeatureTestModule(VideosModule);
    service = module.get(UploadCompletionService);
    repository = module.get(VideosRepository, { strict: false });
  });

  beforeEach(async () => {
    await cleanUp();
    channel = await createChannel(module.get(DataSource));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await cleanUp();
    await module.close();
  });

  async function cleanUp(): Promise<void> {
    await purgeVideoQueues(module);
    await cleanVideos(module);
  }

  /** Rascunho com todas as partes já no storage. */
  async function uploadFile(): Promise<Video> {
    const uploads = module.get(VideoUploadService);
    const { public_id } = await uploads.start(channel.user_id, {
      file_name: 'ferias.mp4',
      file_size: FILE_SIZE,
      content_type: 'video/mp4',
    });
    const { parts } = await uploads.createPartUrls(
      public_id,
      channel.user_id,
      [1],
    );
    await fetch(parts[0].url, {
      method: 'PUT',
      body: Buffer.alloc(FILE_SIZE),
    });
    return findVideo(public_id);
  }

  async function findVideo(publicId: string): Promise<Video> {
    const video = await repository.findWithUploadByPublicId(publicId);
    return video!;
  }

  const complete = ({ public_id }: Video) =>
    service.complete(public_id, channel.user_id);

  const jobOf = ({ id }: Video) => JSON.stringify({ videoId: id });

  it('should assemble the file, save the status and queue one job', async () => {
    const video = await uploadFile();

    await complete(video);

    const storage = module.get(ObjectStorage, { strict: false });
    expect(await storage.getSize(video.video_key)).toBe(FILE_SIZE);
    expect(await findVideo(video.public_id)).toMatchObject({
      status: VideoStatus.PROCESSING,
      upload_id: null,
    });
    expect(await receiveMessageBodies(module)).toEqual([jobOf(video)]);
  });

  it('should queue another job when repeated during the processing', async () => {
    const video = await uploadFile();
    await complete(video);

    const repeated = await complete(video);

    expect(repeated.status).toBe(VideoStatus.PROCESSING);
    expect(await receiveMessageBodies(module)).toEqual([
      jobOf(video),
      jobOf(video),
    ]);
  });

  it('should do nothing when the video is already processed', async () => {
    const video = await createVideo(module.get(DataSource), channel, {
      status: VideoStatus.READY,
      upload_id: null,
    });

    expect((await complete(video)).status).toBe(VideoStatus.READY);
    expect(await receiveMessageBodies(module)).toEqual([]);
  });

  it('should finish on the next call when saving the status fails', async () => {
    const video = await uploadFile();
    jest
      .spyOn(repository, 'transition')
      .mockRejectedValueOnce(new Error('database down'));
    await expect(complete(video)).rejects.toThrow('database down');
    expect((await findVideo(video.public_id)).status).toBe(VideoStatus.DRAFT);

    const repeated = await complete(video);

    expect(repeated.status).toBe(VideoStatus.PROCESSING);
    expect(await receiveMessageBodies(module)).toEqual([jobOf(video)]);
  });

  it('should queue the job on the next call when the queue was unavailable', async () => {
    const video = await uploadFile();
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
    jest
      .spyOn(module.get(VideoJobPublisher, { strict: false }), 'publish')
      .mockRejectedValueOnce(new Error('queue down'));
    await expect(complete(video)).rejects.toThrow(
      ProcessingQueueUnavailableException,
    );
    expect((await findVideo(video.public_id)).status).toBe(
      VideoStatus.PROCESSING,
    );

    await complete(video);

    expect(await receiveMessageBodies(module)).toEqual([jobOf(video)]);
  });

  it('should accept two calls at the same time', async () => {
    const video = await uploadFile();

    const results = await Promise.all([complete(video), complete(video)]);

    expect(results.map(({ status }) => status)).toEqual([
      VideoStatus.PROCESSING,
      VideoStatus.PROCESSING,
    ]);
  });
});
