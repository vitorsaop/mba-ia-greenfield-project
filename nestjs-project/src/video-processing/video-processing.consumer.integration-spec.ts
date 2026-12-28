import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import {
  countMessages,
  getQueueConfig,
  purgeVideoQueues,
  sendRawMessage,
} from '../test/video-queue';
import {
  cleanVideos,
  createChannel,
  createFeatureTestModule,
  createVideo,
} from '../test/videos';
import { waitUntil } from '../test/wait-until';
import { VideoJobPublisher } from '../video-queue/video-job-publisher';
import {
  VideoFailureReason,
  VideoStatus,
} from '../videos/entities/video.entity';
import { VideosRepository } from '../videos/videos.repository';
import { VideoProcessingModule } from './video-processing.module';
import { VideoProcessingService } from './video-processing.service';

// Três tentativas com 2 s de visibilidade, mais o encerramento do consumidor.
jest.setTimeout(30_000);

interface TestWorker {
  module: TestingModule;
  process: jest.SpyInstance<Promise<void>, [string]>;
}

describe('VideoProcessingConsumer (integration)', () => {
  let worker: TestWorker;

  beforeAll(async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
    worker = await startWorker();
  });

  beforeEach(async () => {
    worker.process.mockReset().mockResolvedValue();
    await purgeVideoQueues(worker.module);
    await cleanVideos(worker.module);
  });

  afterAll(async () => {
    await purgeVideoQueues(worker.module);
    await cleanVideos(worker.module);
    await worker.module.close();
    jest.restoreAllMocks();
  });

  async function startWorker(): Promise<TestWorker> {
    const module = await createFeatureTestModule(VideoProcessingModule);
    const process = jest
      .spyOn(module.get(VideoProcessingService), 'process')
      .mockResolvedValue();
    await module.init();
    return { module, process };
  }

  const publish = (videoId: string) =>
    worker.module.get(VideoJobPublisher, { strict: false }).publish(videoId);

  const queueIsEmpty = async () => (await countMessages(worker.module)) === 0;

  it('should process a job and remove it from the queue', async () => {
    const videoId = randomUUID();

    await publish(videoId);
    await waitUntil(() => worker.process.mock.calls.length > 0);
    await waitUntil(queueIsEmpty);

    expect(worker.process.mock.calls).toEqual([[videoId]]);
  });

  it('should try again a job that failed', async () => {
    const videoId = randomUUID();
    worker.process.mockRejectedValueOnce(new Error('storage down'));

    await publish(videoId);
    await waitUntil(() => worker.process.mock.calls.length === 2);
    await waitUntil(queueIsEmpty);

    expect(worker.process.mock.calls).toEqual([[videoId], [videoId]]);
  });

  it('should fail the video after three attempts and leave the DLQ empty', async () => {
    const dataSource = worker.module.get(DataSource);
    const repository = worker.module.get(VideosRepository, { strict: false });
    const { id } = await createVideo(
      dataSource,
      await createChannel(dataSource),
      { status: VideoStatus.PROCESSING, upload_id: null },
    );
    worker.process.mockRejectedValue(new Error('storage down'));

    await publish(id);
    await waitUntil(
      async () =>
        (await repository.findById(id))?.status === VideoStatus.FAILED,
    );

    const { deadLetterUrl } = getQueueConfig(worker.module);
    await waitUntil(
      async () => (await countMessages(worker.module, deadLetterUrl)) === 0,
    );
    expect(worker.process).toHaveBeenCalledTimes(3);
    expect((await repository.findById(id))?.failure_reason).toBe(
      VideoFailureReason.PROCESSING_FAILED,
    );
  });

  it('should discard a malformed message and process the next job', async () => {
    const videoId = randomUUID();

    await sendRawMessage(worker.module, 'not a job');
    await publish(videoId);
    await waitUntil(() => worker.process.mock.calls.length > 0);
    await waitUntil(queueIsEmpty);

    expect(worker.process.mock.calls).toEqual([[videoId]]);
  });

  it('should not deliver again a job that takes longer than the visibility timeout', async () => {
    const { visibilityTimeoutSeconds } = getQueueConfig(worker.module);
    worker.process.mockImplementation(() =>
      sleep((visibilityTimeoutSeconds + 2) * 1000),
    );

    await publish(randomUUID());
    await waitUntil(() => worker.process.mock.calls.length > 0);
    await waitUntil(queueIsEmpty);

    expect(worker.process).toHaveBeenCalledTimes(1);
  });

  it('should share the jobs with another worker at the same time', async () => {
    const other = await startWorker();
    let released = false;
    const holdJob = () => waitUntil(() => released);
    worker.process.mockImplementation(holdJob);
    other.process.mockImplementation(holdJob);
    const videoIds = [randomUUID(), randomUUID()];

    await Promise.all(videoIds.map(publish));
    await waitUntil(
      () =>
        worker.process.mock.calls.length === 1 &&
        other.process.mock.calls.length === 1,
    );
    released = true;
    await other.module.close();

    const received = [worker, other].map(
      ({ process }) => process.mock.calls[0][0],
    );
    expect(received.sort()).toEqual(videoIds.sort());
  });

  it('should finish the job in progress before shutting down', async () => {
    const closing = await startWorker();
    let finished = false;
    closing.process.mockImplementation(async () => {
      await sleep(1_500);
      finished = true;
    });
    worker.process.mockImplementation(() => sleep(1_500));

    await Promise.all([publish(randomUUID()), publish(randomUUID())]);
    await waitUntil(() => closing.process.mock.calls.length === 1);
    await closing.module.close();

    expect(finished).toBe(true);
    await waitUntil(queueIsEmpty);
  });
});
