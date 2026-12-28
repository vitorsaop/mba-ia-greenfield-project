import { type Message, SQSClient } from '@aws-sdk/client-sqs';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { Consumer } from 'sqs-consumer';
import queueConfig from '../config/queue.config';
import { InvalidVideoJobError, parseVideoJob } from '../video-queue/video-job';
import { VideoProcessingService } from './video-processing.service';

// Uma consulta em andamento atrasa o encerramento do worker. Este valor cabe
// no prazo que o Docker dá por padrão.
const WAIT_TIME_SECONDS = 5;
// Sem esta pausa, o consumidor repetiria a consulta dezenas de vezes por
// segundo enquanto a fila estivesse fora do ar.
const POLLING_PAUSE_MS = 1_000;
const MAX_SHUTDOWN_WAIT_MS = 5 * 60_000;

type VideoJobHandler = (videoId: string) => Promise<void>;

@Injectable()
export class VideoProcessingConsumer
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(VideoProcessingConsumer.name);
  private readonly consumers: Consumer[];

  constructor(
    private readonly sqs: SQSClient,
    @Inject(queueConfig.KEY)
    private readonly config: ConfigType<typeof queueConfig>,
    videoProcessing: VideoProcessingService,
  ) {
    this.consumers = [
      this.createConsumer(config.url, (videoId) =>
        videoProcessing.process(videoId),
      ),
      this.createConsumer(config.deadLetterUrl, (videoId) =>
        videoProcessing.markAsFailed(videoId),
      ),
    ];
  }

  onApplicationBootstrap(): void {
    this.consumers.forEach((consumer) => consumer.start());
    this.logger.log('Waiting for video jobs');
  }

  /** Espera os jobs em andamento, antes de a conexão com o banco fechar. */
  async onModuleDestroy(): Promise<void> {
    await Promise.all(this.consumers.map(stopConsumer));
  }

  private createConsumer(queueUrl: string, handler: VideoJobHandler): Consumer {
    const consumer = Consumer.create({
      queueUrl,
      sqs: this.sqs,
      visibilityTimeout: this.config.visibilityTimeoutSeconds,
      heartbeatInterval: this.config.heartbeatIntervalSeconds,
      waitTimeSeconds: WAIT_TIME_SECONDS,
      pollingWaitTimeMs: POLLING_PAUSE_MS,
      pollingCompleteWaitTimeMs: MAX_SHUTDOWN_WAIT_MS,
      handleMessage: (message) => this.handleMessage(message, handler),
    });
    consumer.on('error', (error) => this.logger.error(error.message));
    consumer.on('processing_error', (error, { Body }) =>
      this.logger.error(`Job ${Body} failed: ${error.message}`, error.stack),
    );
    return consumer;
  }

  /**
   * Devolver a mensagem a remove da fila. Um erro a mantém lá, para uma nova
   * tentativa.
   */
  private async handleMessage(
    message: Message,
    handler: VideoJobHandler,
  ): Promise<Message> {
    try {
      const { videoId } = parseVideoJob(message.Body);
      await handler(videoId);
    } catch (error) {
      if (!(error instanceof InvalidVideoJobError)) {
        throw error;
      }
      this.logger.error(`Discarded malformed message ${message.MessageId}`);
    }
    return message;
  }
}

async function stopConsumer(consumer: Consumer): Promise<void> {
  if (!consumer.status.isRunning) {
    return;
  }
  await new Promise<void>((resolve) => {
    consumer.once('stopped', () => resolve());
    consumer.stop();
  });
}
