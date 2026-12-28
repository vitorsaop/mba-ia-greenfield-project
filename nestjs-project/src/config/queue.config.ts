import { registerAs } from '@nestjs/config';

export default registerAs('queue', () => ({
  endpoint: process.env.SQS_ENDPOINT,
  url: process.env.SQS_QUEUE_URL!,
  deadLetterUrl: process.env.SQS_DLQ_URL!,
  visibilityTimeoutSeconds: parseInt(
    process.env.SQS_VISIBILITY_TIMEOUT_SECONDS || '120',
    10,
  ),
  heartbeatIntervalSeconds: parseInt(
    process.env.SQS_HEARTBEAT_INTERVAL_SECONDS || '30',
    10,
  ),
}));
