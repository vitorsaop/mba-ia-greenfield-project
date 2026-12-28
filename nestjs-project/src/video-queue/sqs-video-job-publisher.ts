import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import queueConfig from '../config/queue.config';
import { serializeVideoJob } from './video-job';
import { VideoJobPublisher } from './video-job-publisher';

@Injectable()
export class SqsVideoJobPublisher extends VideoJobPublisher {
  constructor(
    private readonly sqs: SQSClient,
    @Inject(queueConfig.KEY)
    private readonly config: ConfigType<typeof queueConfig>,
  ) {
    super();
  }

  async publish(videoId: string): Promise<void> {
    await this.sqs.send(
      new SendMessageCommand({
        QueueUrl: this.config.url,
        MessageBody: serializeVideoJob({ videoId }),
      }),
    );
  }
}
