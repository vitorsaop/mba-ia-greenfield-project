import { S3Client } from '@aws-sdk/client-s3';
import { Module } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import storageConfig from '../config/storage.config';
import { MultipartStorage } from './multipart-storage';
import { ObjectStorage } from './object-storage';
import { S3MultipartStorage } from './s3-multipart-storage';
import { S3ObjectStorage } from './s3-object-storage';
import { S3_INTERNAL_CLIENT, S3_PUBLIC_CLIENT } from './storage.constants';

const createClient = (endpoint?: string): S3Client =>
  new S3Client({
    endpoint,
    forcePathStyle: true,
    // As partes são enviadas pelo cliente: a API não tem o conteúdo para
    // calcular o checksum que o SDK incluiria na assinatura.
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });

@Module({
  providers: [
    {
      provide: S3_INTERNAL_CLIENT,
      inject: [storageConfig.KEY],
      useFactory: (config: ConfigType<typeof storageConfig>) =>
        createClient(config.endpoint),
    },
    {
      provide: S3_PUBLIC_CLIENT,
      inject: [storageConfig.KEY],
      useFactory: (config: ConfigType<typeof storageConfig>) =>
        createClient(config.publicEndpoint),
    },
    { provide: MultipartStorage, useClass: S3MultipartStorage },
    { provide: ObjectStorage, useClass: S3ObjectStorage },
  ],
  exports: [MultipartStorage, ObjectStorage],
})
export class StorageModule {}
