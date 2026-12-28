import type { INestApplicationContext } from '@nestjs/common';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import { VideoProcessingConsumer } from './video-processing/video-processing.consumer';
import { WorkerModule } from './worker.module';

const SHUTDOWN_TIMEOUT_MS = 15_000;

describe('WorkerModule (integration)', () => {
  let worker: INestApplicationContext;

  beforeAll(async () => {
    worker = await NestFactory.createApplicationContext(WorkerModule, {
      logger: false,
      abortOnError: false,
    });
  });

  afterAll(async () => {
    await worker.close();
  }, SHUTDOWN_TIMEOUT_MS);

  it('should start the consumer with the real settings', () => {
    const consumer = worker.get(VideoProcessingConsumer, { strict: false });

    expect(consumer).toBeInstanceOf(VideoProcessingConsumer);
  });

  it('should not have an HTTP server', () => {
    expect(worker.get(HttpAdapterHost).httpAdapter).toBeNull();
  });
});
