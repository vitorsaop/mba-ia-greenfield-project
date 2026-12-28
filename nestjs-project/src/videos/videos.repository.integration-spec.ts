import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import type { Channel } from '../channels/entities/channel.entity';
import {
  ALL_ENTITIES,
  cleanAllTables,
  createTestDataSource,
} from '../test/create-test-data-source';
import { createChannel, createVideo } from '../test/videos';
import { Video, VideoStatus } from './entities/video.entity';
import * as publicIdUtil from './public-id.util';
import { type NewVideo, VideosRepository } from './videos.repository';

describe('VideosRepository (integration)', () => {
  let dataSource: DataSource;
  let repository: VideosRepository;
  let channel: Channel;

  beforeAll(async () => {
    dataSource = createTestDataSource(ALL_ENTITIES);
    await dataSource.initialize();
    repository = new VideosRepository(dataSource.getRepository(Video));
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    channel = await createChannel(dataSource);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await cleanAllTables(dataSource);
    await dataSource.destroy();
  });

  const newVideo = (): NewVideo => ({
    id: randomUUID(),
    channel_id: channel.id,
    title: 'Férias',
    file_name: 'ferias.mp4',
    content_type: 'video/mp4',
    file_size: 10 * 1024 ** 3,
    upload_id: 'upload-1',
    video_key: 'videos/1/original',
  });

  describe('insertWithUniquePublicId', () => {
    it('should save the draft and return the defaults set by the database', async () => {
      const video = await repository.insertWithUniquePublicId(newVideo());

      const saved = await repository.findById(video.id);
      expect(video.status).toBe(VideoStatus.DRAFT);
      expect(saved).toMatchObject({
        public_id: video.public_id,
        status: VideoStatus.DRAFT,
        file_size: 10 * 1024 ** 3,
      });
    });

    it('should use another code when the generated one is taken', async () => {
      const { public_id: taken } = await createVideo(dataSource, channel);
      const generate = jest
        .spyOn(publicIdUtil, 'generatePublicId')
        .mockReturnValueOnce(taken);

      const video = await repository.insertWithUniquePublicId(newVideo());

      expect(generate).toHaveBeenCalledTimes(2);
      expect(video.public_id).not.toBe(taken);
    });

    it('should not retry other database errors', async () => {
      const generate = jest.spyOn(publicIdUtil, 'generatePublicId');

      await expect(
        repository.insertWithUniquePublicId({
          ...newVideo(),
          channel_id: randomUUID(),
        }),
      ).rejects.toThrow(/foreign key/);
      expect(generate).toHaveBeenCalledTimes(1);
    });
  });

  describe('find', () => {
    it('should load upload_id only in the query made for the upload', async () => {
      const { public_id } = await createVideo(dataSource, channel);

      const video = await repository.findByPublicId(public_id);
      const withUpload = await repository.findWithUploadByPublicId(public_id);

      expect(video?.upload_id).toBeUndefined();
      expect(withUpload?.upload_id).toBe('upload-1');
      expect(video?.channel.id).toBe(channel.id);
      expect(withUpload?.channel.id).toBe(channel.id);
    });

    it('should return null when the video does not exist', async () => {
      expect(await repository.findById(randomUUID())).toBeNull();
      expect(await repository.findByPublicId('missing')).toBeNull();
      expect(await repository.findWithUploadByPublicId('missing')).toBeNull();
    });
  });

  describe('transition', () => {
    it('should change the status together with the other fields', async () => {
      const { id } = await createVideo(dataSource, channel);

      const changed = await repository.transition(
        id,
        VideoStatus.DRAFT,
        VideoStatus.PROCESSING,
        { title: 'Novo título' },
      );

      expect(changed).toBe(true);
      expect(await repository.findById(id)).toMatchObject({
        status: VideoStatus.PROCESSING,
        title: 'Novo título',
      });
    });

    it('should change nothing when the current status is another one', async () => {
      const { id } = await createVideo(dataSource, channel, {
        status: VideoStatus.READY,
      });

      const changed = await repository.transition(
        id,
        VideoStatus.DRAFT,
        VideoStatus.PROCESSING,
        { title: 'Novo título' },
      );

      expect(changed).toBe(false);
      expect(await repository.findById(id)).toMatchObject({
        status: VideoStatus.READY,
        title: 'Vídeo de teste',
      });
    });

    it('should let only one of two simultaneous changes take effect', async () => {
      const { id } = await createVideo(dataSource, channel);
      const change = () =>
        repository.transition(id, VideoStatus.DRAFT, VideoStatus.PROCESSING);

      const results = await Promise.all([change(), change()]);

      expect(results.sort()).toEqual([false, true]);
    });
  });
});
