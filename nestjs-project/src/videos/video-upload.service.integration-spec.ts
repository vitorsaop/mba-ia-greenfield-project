import type { TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import type { Channel } from '../channels/entities/channel.entity';
import {
  MultipartStorage,
  UploadNotFoundError,
} from '../storage/multipart-storage';
import {
  cleanVideos,
  createChannel,
  createFeatureTestModule,
} from '../test/videos';
import { VideoStatus } from './entities/video.entity';
import { toMultipartUpload } from './upload-progress.service';
import { VideoUploadService } from './video-upload.service';
import { PART_SIZE } from './videos.constants';
import { VideosModule } from './videos.module';
import { VideosRepository } from './videos.repository';

describe('VideoUploadService (integration)', () => {
  let module: TestingModule;
  let service: VideoUploadService;
  let repository: VideosRepository;
  let storage: MultipartStorage;
  let channel: Channel;

  beforeAll(async () => {
    module = await createFeatureTestModule(VideosModule);
    service = module.get(VideoUploadService);
    repository = module.get(VideosRepository, { strict: false });
    storage = module.get(MultipartStorage, { strict: false });
  });

  beforeEach(async () => {
    await cleanVideos(module);
    channel = await createChannel(module.get(DataSource));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await cleanVideos(module);
    await module.close();
  });

  const startUpload = (file_size = 1024) =>
    service.start(channel.user_id, {
      file_name: 'ferias.mp4',
      file_size,
      content_type: 'video/mp4',
    });

  async function sendPart(
    publicId: string,
    partNumber: number,
    size: number,
  ): Promise<Response> {
    const { parts } = await service.createPartUrls(publicId, channel.user_id, [
      partNumber,
    ]);
    return fetch(parts[0].url, { method: 'PUT', body: Buffer.alloc(size) });
  }

  describe('start', () => {
    it('should save a draft whose upload is open in the storage', async () => {
      const { public_id } = await startUpload();

      const video = await repository.findWithUploadByPublicId(public_id);
      expect(video).toMatchObject({
        channel_id: channel.id,
        status: VideoStatus.DRAFT,
        video_key: `videos/${video?.id}/original`,
      });
      expect(await storage.listParts(toMultipartUpload(video!))).toEqual([]);
    });

    it('should cancel the upload in the storage when the draft is not saved', async () => {
      const insert = jest
        .spyOn(repository, 'insertWithUniquePublicId')
        .mockRejectedValue(new Error('insert failed'));

      await expect(startUpload()).rejects.toThrow('insert failed');

      const [draft] = insert.mock.calls[0];
      await expect(storage.listParts(toMultipartUpload(draft))).rejects.toThrow(
        UploadNotFoundError,
      );
    });
  });

  describe('createPartUrls', () => {
    it('should return a URL that stores the part it was requested for', async () => {
      const { public_id } = await startUpload(PART_SIZE + 5);

      const response = await sendPart(public_id, 2, 5);

      const video = await repository.findWithUploadByPublicId(public_id);
      expect(response.status).toBe(200);
      expect(await storage.listParts(toMultipartUpload(video!))).toMatchObject([
        { partNumber: 2, size: 5 },
      ]);
    });
  });

  describe('getUpload', () => {
    it('should list only the parts that reached the storage', async () => {
      const { public_id } = await startUpload(PART_SIZE + 5);
      await sendPart(public_id, 2, 5);

      const upload = await service.getUpload(public_id, channel.user_id);

      expect(upload).toMatchObject({
        status: VideoStatus.DRAFT,
        part_count: 2,
        uploaded_parts: [{ part_number: 2, size: 5 }],
      });
    });
  });
});
