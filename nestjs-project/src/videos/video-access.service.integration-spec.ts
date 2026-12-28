import type { DataSource } from 'typeorm';
import { VideoOwnershipRequiredException } from '../common/exceptions/domain.exception';
import {
  ALL_ENTITIES,
  cleanAllTables,
  createTestDataSource,
} from '../test/create-test-data-source';
import { createChannel, createVideo } from '../test/videos';
import { Video } from './entities/video.entity';
import { VideoAccessService } from './video-access.service';
import { VideosRepository } from './videos.repository';

describe('VideoAccessService (integration)', () => {
  let dataSource: DataSource;
  let service: VideoAccessService;

  beforeAll(async () => {
    dataSource = createTestDataSource(ALL_ENTITIES);
    await dataSource.initialize();
    await cleanAllTables(dataSource);
    service = new VideoAccessService(
      new VideosRepository(dataSource.getRepository(Video)),
    );
  });

  afterAll(async () => {
    await cleanAllTables(dataSource);
    await dataSource.destroy();
  });

  it('should find the owner through the channel of the video', async () => {
    const channel = await createChannel(dataSource);
    const otherChannel = await createChannel(dataSource);
    const { id, public_id } = await createVideo(dataSource, channel);

    const owned = await service.getOwned(public_id, channel.user_id);

    expect(owned.id).toBe(id);
    await expect(
      service.getOwned(public_id, otherChannel.user_id),
    ).rejects.toThrow(VideoOwnershipRequiredException);
  });
});
