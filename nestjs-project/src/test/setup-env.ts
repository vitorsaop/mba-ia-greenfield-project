// Os testes rodam dentro da rede Docker e não podem disputar mensagens com o
// worker, por isso usam o storage pelo endereço interno e filas próprias.
const testQueueUrl = `${process.env.SQS_ENDPOINT}/000000000000/video-processing-test`;

process.env.S3_PUBLIC_ENDPOINT = process.env.S3_ENDPOINT;
process.env.SQS_QUEUE_URL = testQueueUrl;
process.env.SQS_DLQ_URL = `${testQueueUrl}-dlq`;
process.env.SQS_VISIBILITY_TIMEOUT_SECONDS = '2';
process.env.SQS_HEARTBEAT_INTERVAL_SECONDS = '1';
