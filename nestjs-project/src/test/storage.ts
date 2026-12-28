import {
  DeleteObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import type { INestApplicationContext } from '@nestjs/common';
import { ConfigModule, type ConfigType } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import storageConfig from '../config/storage.config';
import {
  MultipartStorage,
  type MultipartUpload,
  UploadNotFoundError,
} from '../storage/multipart-storage';
import { S3_INTERNAL_CLIENT } from '../storage/storage.constants';
import { StorageModule } from '../storage/storage.module';
import { Video } from '../videos/entities/video.entity';
import { toMultipartUpload } from '../videos/upload-progress.service';

/** Menor tamanho que o S3 aceita para uma parte que não seja a última. */
export const MIN_PART_SIZE = 5 * 1024 * 1024;

export async function createStorageTestModule(): Promise<TestingModule> {
  return Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, load: [storageConfig] }),
      StorageModule,
    ],
  }).compile();
}

export async function deleteObject(
  context: INestApplicationContext,
  key: string,
): Promise<void> {
  await getClient(context).send(
    new DeleteObjectCommand({ Bucket: getBucket(context), Key: key }),
  );
}

export async function listKeys(
  context: INestApplicationContext,
  prefix: string,
): Promise<string[]> {
  const { Contents = [] } = await getClient(context).send(
    new ListObjectsV2Command({ Bucket: getBucket(context), Prefix: prefix }),
  );
  return Contents.map(({ Key }) => Key!);
}

export async function abortUpload(
  context: INestApplicationContext,
  upload: MultipartUpload,
): Promise<void> {
  try {
    await context.get(MultipartStorage, { strict: false }).abort(upload);
  } catch (error) {
    if (!(error instanceof UploadNotFoundError)) throw error;
  }
}

/** Remove do storage as partes e os arquivos dos vídeos que estão no banco. */
export async function deleteStoredVideos(
  context: INestApplicationContext,
): Promise<void> {
  const videos = await context
    .get(DataSource, { strict: false })
    .getRepository(Video)
    .createQueryBuilder('video')
    .addSelect('video.upload_id')
    .getMany();
  for (const video of videos) {
    if (video.upload_id) {
      await abortUpload(context, toMultipartUpload(video));
    }
    await deleteObject(context, video.video_key);
    if (video.thumbnail_key) {
      await deleteObject(context, video.thumbnail_key);
    }
  }
}

function getClient(context: INestApplicationContext): S3Client {
  return context.get<S3Client>(S3_INTERNAL_CLIENT, { strict: false });
}

function getBucket(context: INestApplicationContext): string {
  return context.get<ConfigType<typeof storageConfig>>(storageConfig.KEY, {
    strict: false,
  }).bucket;
}
