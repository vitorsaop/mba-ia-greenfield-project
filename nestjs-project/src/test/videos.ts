import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplicationContext, Type } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';
import queueConfig from '../config/queue.config';
import storageConfig from '../config/storage.config';
import { ObjectStorage } from '../storage/object-storage';
import { User } from '../users/entities/user.entity';
import { Video, VideoStatus } from '../videos/entities/video.entity';
import { generatePublicId } from '../videos/public-id.util';
import {
  ALL_ENTITIES,
  cleanAllTables,
  createTestDataSource,
} from './create-test-data-source';
import { deleteStoredVideos } from './storage';

/** O módulo informado, com banco, storage e fila reais. */
export async function createFeatureTestModule(
  feature: Type,
): Promise<TestingModule> {
  return Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        load: [queueConfig, storageConfig],
      }),
      TypeOrmModule.forRoot(createTestDataSource(ALL_ENTITIES).options),
      feature,
    ],
  }).compile();
}

/** Apaga os vídeos, com seus arquivos, e os demais registros. */
export async function cleanVideos(
  context: INestApplicationContext,
): Promise<void> {
  await deleteStoredVideos(context);
  await cleanAllTables(context.get(DataSource));
}

export async function createChannel(dataSource: DataSource): Promise<Channel> {
  const suffix = randomUUID().slice(0, 8);
  const users = dataSource.getRepository(User);
  const channels = dataSource.getRepository(Channel);
  const user = await users.save(
    users.create({
      email: `owner_${suffix}@example.com`,
      password: 'hashed',
      is_confirmed: true,
    }),
  );
  return channels.save(
    channels.create({
      name: `Canal ${suffix}`,
      nickname: `owner_${suffix}`,
      user_id: user.id,
    }),
  );
}

export function buildVideo(overrides: Partial<Video> = {}): Partial<Video> {
  const id = overrides.id ?? randomUUID();
  return {
    id,
    public_id: generatePublicId(),
    title: 'Vídeo de teste',
    file_name: 'video.mp4',
    content_type: 'video/mp4',
    file_size: 1024,
    upload_id: 'upload-1',
    video_key: `videos/${id}/original`,
    ...overrides,
  };
}

export async function createVideo(
  dataSource: DataSource,
  channel: Channel,
  overrides: Partial<Video> = {},
): Promise<Video> {
  const videos = dataSource.getRepository(Video);
  return videos.save(
    videos.create(buildVideo({ ...overrides, channel_id: channel.id })),
  );
}

export interface ReadyVideo {
  video: Video;
  content: Buffer;
  thumbnail: Buffer;
}

/** Vídeo já processado, com o arquivo e a thumbnail gravados no storage. */
export async function createReadyVideo(
  context: INestApplicationContext,
  channel: Channel,
  overrides: Partial<Video> = {},
): Promise<ReadyVideo> {
  const id = randomUUID();
  const content = randomBytes(4096);
  const thumbnail = randomBytes(256);
  const thumbnailKey = `videos/${id}/thumbnail.jpg`;
  const video = await createVideo(context.get(DataSource), channel, {
    id,
    status: VideoStatus.READY,
    upload_id: null,
    file_size: content.length,
    thumbnail_key: thumbnailKey,
    duration_seconds: 12.5,
    width: 1280,
    height: 720,
    ...overrides,
  });
  const storage = context.get(ObjectStorage, { strict: false });
  await storage.put(video.video_key, content, video.content_type);
  await storage.put(thumbnailKey, thumbnail, 'image/jpeg');
  return { video, content, thumbnail };
}
