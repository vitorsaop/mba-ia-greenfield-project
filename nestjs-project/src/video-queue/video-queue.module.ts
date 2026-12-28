import { SQSClient } from '@aws-sdk/client-sqs';
import { Module } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import queueConfig from '../config/queue.config';
import { SqsVideoJobPublisher } from './sqs-video-job-publisher';
import { VideoJobPublisher } from './video-job-publisher';

// Sem este limite, o SDK esperaria sem prazo por uma fila inacessível.
const CONNECTION_TIMEOUT_MS = 3_000;

@Module({
  providers: [
    {
      provide: SQSClient,
      inject: [queueConfig.KEY],
      useFactory: (config: ConfigType<typeof queueConfig>) =>
        new SQSClient({
          endpoint: config.endpoint,
          requestHandler: { connectionTimeout: CONNECTION_TIMEOUT_MS },
        }),
    },
    { provide: VideoJobPublisher, useClass: SqsVideoJobPublisher },
  ],
  exports: [SQSClient, VideoJobPublisher],
})
export class VideoQueueModule {}
