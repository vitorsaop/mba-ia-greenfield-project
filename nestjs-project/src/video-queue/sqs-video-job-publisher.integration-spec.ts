import { randomUUID } from 'node:crypto';
import { SQSClient } from '@aws-sdk/client-sqs';
import type { TestingModule } from '@nestjs/testing';
import {
  createVideoQueueTestModule,
  getQueueConfig,
  purgeVideoQueues,
  receiveMessageBodies,
} from '../test/video-queue';
import { SqsVideoJobPublisher } from './sqs-video-job-publisher';
import { VideoJobPublisher } from './video-job-publisher';

const MAX_RECEIVE_COUNT = 3;

describe('SqsVideoJobPublisher (integration)', () => {
  let module: TestingModule;
  let publisher: VideoJobPublisher;

  beforeAll(async () => {
    module = await createVideoQueueTestModule();
    publisher = module.get(VideoJobPublisher);
  });

  beforeEach(async () => {
    await purgeVideoQueues(module);
  });

  afterAll(async () => {
    await purgeVideoQueues(module);
    await module.close();
  });

  it('should put a message with only the video id in the queue', async () => {
    const videoId = randomUUID();

    await publisher.publish(videoId);

    expect(await receiveMessageBodies(module)).toEqual([
      JSON.stringify({ videoId }),
    ]);
  });

  it('should fail when the queue is unreachable', async () => {
    const { url } = getQueueConfig(module);
    const unreachable = 'http://queue:1';
    const sqs = new SQSClient({ endpoint: unreachable, maxAttempts: 1 });
    const offlinePublisher = new SqsVideoJobPublisher(sqs, {
      ...getQueueConfig(module),
      url: url.replace(new URL(url).origin, unreachable),
    });

    await expect(offlinePublisher.publish(randomUUID())).rejects.toThrow();
  });

  it('should move a message to the DLQ after three failed attempts', async () => {
    const videoId = randomUUID();
    await publisher.publish(videoId);

    for (let attempt = 1; attempt <= MAX_RECEIVE_COUNT; attempt++) {
      expect(await receiveMessageBodies(module)).toHaveLength(1);
    }

    expect(await receiveMessageBodies(module)).toEqual([]);
    expect(
      await receiveMessageBodies(module, getQueueConfig(module).deadLetterUrl),
    ).toEqual([JSON.stringify({ videoId })]);
  });
});
