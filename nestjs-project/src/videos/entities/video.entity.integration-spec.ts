import { randomUUID } from 'node:crypto';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { Channel } from '../../channels/entities/channel.entity';
import {
  ALL_ENTITIES,
  cleanAllTables,
  createTestDataSource,
} from '../../test/create-test-data-source';
import { User } from '../../users/entities/user.entity';
import { Video, VideoStatus } from './video.entity';

const TEN_GIB = 10_737_418_240;

describe('Video entity (integration)', () => {
  let dataSource: DataSource;
  let videoRepository: Repository<Video>;
  let channel: Channel;

  beforeAll(async () => {
    dataSource = createTestDataSource(ALL_ENTITIES);
    await dataSource.initialize();
    videoRepository = dataSource.getRepository(Video);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    channel = await createChannel();
  });

  async function createChannel(): Promise<Channel> {
    const user = await dataSource
      .getRepository(User)
      .save({ email: 'owner@example.com', password: 'hashed' });
    return dataSource
      .getRepository(Channel)
      .save({ name: 'Owner', nickname: 'owner', user_id: user.id });
  }

  function buildVideo(overrides: Partial<Video> = {}): Video {
    const id = randomUUID();
    return videoRepository.create({
      id,
      public_id: id.slice(0, 11),
      channel_id: channel.id,
      title: 'My video',
      file_name: 'my-video.mp4',
      content_type: 'video/mp4',
      file_size: 1024,
      video_key: `videos/${id}/original`,
      ...overrides,
    });
  }

  it('should start as draft, keeping the id given by the application', async () => {
    const video = buildVideo();
    await videoRepository.save(video);

    const found = await videoRepository.findOneByOrFail({ id: video.id });

    expect(found.status).toBe(VideoStatus.DRAFT);
    expect(found.created_at).toBeInstanceOf(Date);
    expect(found.updated_at).toBeInstanceOf(Date);
    expect(found).toMatchObject({
      failure_reason: null,
      thumbnail_key: null,
      duration_seconds: null,
      bit_rate: null,
    });
  });

  it('should reject a duplicated public_id', async () => {
    await videoRepository.save(buildVideo({ public_id: 'abcdefghijk' }));

    await expect(
      videoRepository.save(buildVideo({ public_id: 'abcdefghijk' })),
    ).rejects.toThrow(/unique constraint/);
  });

  it('should reject a channel that does not exist', async () => {
    await expect(
      videoRepository.save(buildVideo({ channel_id: randomUUID() })),
    ).rejects.toThrow(/foreign key constraint/);
  });

  it('should reject a status outside the allowed values', async () => {
    await expect(
      videoRepository.save(buildVideo({ status: 'published' as VideoStatus })),
    ).rejects.toThrow(QueryFailedError);
  });

  it('should read bigint columns back as numbers', async () => {
    const video = buildVideo({ file_size: TEN_GIB, bit_rate: 8_000_000 });
    await videoRepository.save(video);

    const found = await videoRepository.findOneByOrFail({ id: video.id });

    expect(found.file_size).toBe(TEN_GIB);
    expect(found.bit_rate).toBe(8_000_000);
  });

  it('should only return upload_id when explicitly selected', async () => {
    const video = buildVideo({ upload_id: 'upload-1' });
    await videoRepository.save(video);

    const byDefault = await videoRepository.findOneByOrFail({ id: video.id });
    const selected = await videoRepository.findOneOrFail({
      where: { id: video.id },
      select: ['id', 'upload_id'],
    });

    expect(byDefault.upload_id).toBeUndefined();
    expect(selected.upload_id).toBe('upload-1');
  });

  it('should load both sides of the channel relation', async () => {
    const video = buildVideo();
    await videoRepository.save(video);

    const foundVideo = await videoRepository.findOneOrFail({
      where: { id: video.id },
      relations: ['channel'],
    });
    const foundChannel = await dataSource
      .getRepository(Channel)
      .findOneOrFail({ where: { id: channel.id }, relations: ['videos'] });

    expect(foundVideo.channel.id).toBe(channel.id);
    expect(foundChannel.videos.map(({ id }) => id)).toEqual([video.id]);
  });
});
