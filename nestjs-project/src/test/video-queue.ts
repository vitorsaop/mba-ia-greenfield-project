import {
  GetQueueAttributesCommand,
  PurgeQueueCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  SQSClient,
} from '@aws-sdk/client-sqs';
import type { INestApplicationContext } from '@nestjs/common';
import { ConfigModule, type ConfigType } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import queueConfig from '../config/queue.config';
import { VideoQueueModule } from '../video-queue/video-queue.module';

export async function createVideoQueueTestModule(): Promise<TestingModule> {
  return Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, load: [queueConfig] }),
      VideoQueueModule,
    ],
  }).compile();
}

export function getQueueConfig(
  context: INestApplicationContext,
): ConfigType<typeof queueConfig> {
  return context.get<ConfigType<typeof queueConfig>>(queueConfig.KEY, {
    strict: false,
  });
}

export async function purgeVideoQueues(
  context: INestApplicationContext,
): Promise<void> {
  const sqs = context.get(SQSClient, { strict: false });
  const { url, deadLetterUrl } = getQueueConfig(context);
  for (const queueUrl of [url, deadLetterUrl]) {
    await sqs.send(new PurgeQueueCommand({ QueueUrl: queueUrl }));
  }
}

/**
 * Lê o corpo das mensagens disponíveis agora, sem removê-las. Com
 * visibilidade zero, cada leitura conta como uma tentativa que falhou.
 */
export async function receiveMessageBodies(
  context: INestApplicationContext,
  queueUrl = getQueueConfig(context).url,
): Promise<string[]> {
  const { Messages = [] } = await context
    .get(SQSClient, { strict: false })
    .send(
      new ReceiveMessageCommand({
        QueueUrl: queueUrl,
        MaxNumberOfMessages: 10,
        VisibilityTimeout: 0,
      }),
    );
  return Messages.map(({ Body }) => Body ?? '');
}

/** Mensagens que ainda estão na fila, inclusive as que estão em processamento. */
export async function countMessages(
  context: INestApplicationContext,
  queueUrl = getQueueConfig(context).url,
): Promise<number> {
  const { Attributes = {} } = await context
    .get(SQSClient, { strict: false })
    .send(
      new GetQueueAttributesCommand({
        QueueUrl: queueUrl,
        AttributeNames: [
          'ApproximateNumberOfMessages',
          'ApproximateNumberOfMessagesNotVisible',
        ],
      }),
    );
  return Object.values(Attributes).reduce(
    (total, count) => total + Number(count),
    0,
  );
}

export async function sendRawMessage(
  context: INestApplicationContext,
  body: string,
): Promise<void> {
  await context.get(SQSClient, { strict: false }).send(
    new SendMessageCommand({
      QueueUrl: getQueueConfig(context).url,
      MessageBody: body,
    }),
  );
}
