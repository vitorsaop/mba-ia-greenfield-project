import { SQSClient } from '@aws-sdk/client-sqs';
import { createVideoQueueTestModule } from '../test/video-queue';
import { SqsVideoJobPublisher } from './sqs-video-job-publisher';
import { VideoJobPublisher } from './video-job-publisher';

describe('VideoQueueModule', () => {
  it('should provide the publisher and the SQS client', async () => {
    const module = await createVideoQueueTestModule();

    expect(module.get(VideoJobPublisher)).toBeInstanceOf(SqsVideoJobPublisher);
    expect(module.get(SQSClient)).toBeInstanceOf(SQSClient);
    await module.close();
  });
});
