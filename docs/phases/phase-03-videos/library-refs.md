---
libs:
  "@aws-sdk/client-sqs":
    version: "^3.1197.0"
    context7_id: "/aws/aws-sdk-js-v3"
    fetched_at: "2026-12-27T19:17:26-03:00"
  sqs-consumer:
    version: "^15.0.5"
    context7_id: "/bbc/sqs-consumer"
    fetched_at: "2026-12-27T19:17:26-03:00"
  "@aws-sdk/client-s3":
    version: "^3.1197.0"
    context7_id: "/aws/aws-sdk-js-v3"
    fetched_at: "2026-12-27T19:17:26-03:00"
  "@aws-sdk/s3-request-presigner":
    version: "^3.1197.0"
    context7_id: "/aws/aws-sdk-js-v3"
    fetched_at: "2026-12-27T19:17:26-03:00"
sources_mtime:
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-27T19:16:54-03:00"
---

# phase-03-videos — Library References

Distilled docs for the libraries decided in this phase. Versions are the latest on npm on 2026-12-27; none is installed yet. Context7 serves the AWS SDK docs for v3.1191.0, slightly older than the listed version. Keep the three `@aws-sdk/*` packages on the same version.

### @aws-sdk/client-sqs

**Source:** `/aws/aws-sdk-js-v3` (Context7). Used by `phase-03-videos/TD-01`. Requires Node >= 20.

With a custom endpoint (ElasticMQ), set **both** the client `endpoint` and a `QueueUrl` on the same host. In production, omit `endpoint`.

```typescript
import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';

const sqs = new SQSClient({ region, endpoint, credentials });
await sqs.send(
  new SendMessageCommand({ QueueUrl: queueUrl, MessageBody: JSON.stringify({ videoId }) }),
);
```

### sqs-consumer

**Source:** `/bbc/sqs-consumer` (Context7) and the README and type definitions of the published 15.0.5 package. Used by `phase-03-videos/TD-01` and `TD-08`. Requires Node >= 22; peer dependency `@aws-sdk/client-sqs` ^3.1148.0. Ships both ESM and CommonJS builds, so it loads in the project's Jest suite.

```typescript
import { Consumer } from 'sqs-consumer';

const consumer = Consumer.create({
  queueUrl,
  sqs,
  visibilityTimeout: 120, // seconds
  heartbeatInterval: 60, // seconds; must be less than visibilityTimeout
  pollingCompleteWaitTimeMs: 30_000,
  handleMessage: async (message) => {
    await process(message);
    return message; // acknowledges and deletes the message
  },
});
consumer.on('error', onError);
consumer.on('processing_error', onProcessingError);
consumer.start();
```

The timeout values are examples; the plan sets the real ones.

- **Acknowledgement:** returning the message deletes it. Returning `undefined` or `{}` does **not** delete it. Returning `void` is discouraged.
- **Failure:** throwing leaves the message in the queue. The queue's redrive policy moves it to the DLQ after the configured number of receives.
- **Permanent failure (TD-08):** record `failed` and return the message, so it is not retried.
- **Heartbeat:** each beat extends the visibility timeout while the handler runs.
- **Retry delay:** `terminateVisibilityTimeout` accepts a boolean, a number or a function, which allows backoff.
- **Endpoint:** `useQueueUrlAsEndpoint` defaults to `true`, so the consumer calls the host in `queueUrl`.
- **Shutdown:** without `pollingCompleteWaitTimeMs`, `stop()` emits `stopped` immediately, even with a job running. Keep `abort: false`, the default.
- **Batch:** `batchSize` defaults to 1.

### @aws-sdk/client-s3

**Source:** `/aws/aws-sdk-js-v3` (Context7). Used by `phase-03-videos/TD-03`, `TD-04` and `TD-07`. Requires Node >= 20.

```typescript
import { S3Client } from '@aws-sdk/client-s3';

const s3 = new S3Client({
  region,
  endpoint, // internal endpoint for API and worker; a second client uses the public one, only to sign
  forcePathStyle: true, // bucket in the path, needed for MinIO
  credentials,
  requestChecksumCalculation: 'WHEN_REQUIRED',
});
```

- **Upload commands:** `CreateMultipartUploadCommand`, `UploadPartCommand` (signed only), `ListPartsCommand`, `CompleteMultipartUploadCommand`, `AbortMultipartUploadCommand`.
- **`ListPartsCommand`:** takes `Bucket`, `Key`, `UploadId`, `MaxParts` and `PartNumberMarker`. Returns part numbers, ETags and sizes, and is paginated.
- **Checksum:** `requestChecksumCalculation` defaults to `WHEN_SUPPORTED`, which selects a checksum even when the operation does not require one. `WHEN_REQUIRED` avoids that on signed part URLs, whose body the server never sees.

### @aws-sdk/s3-request-presigner

**Source:** `/aws/aws-sdk-js-v3` (Context7). Used by `phase-03-videos/TD-03`, `TD-06` and `TD-09`. Requires Node >= 20.

```typescript
import { GetObjectCommand, UploadPartCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const partUrl = await getSignedUrl(
  publicS3,
  new UploadPartCommand({ Bucket, Key, UploadId, PartNumber }),
  { expiresIn: 3600 },
);

const downloadUrl = await getSignedUrl(
  publicS3,
  new GetObjectCommand({ Bucket, Key, ResponseContentDisposition: contentDisposition }),
  { expiresIn: 3600 },
);
```

- **`expiresIn`:** in seconds; defaults to 900.
- **Host:** the signature covers the host. Sign with the endpoint the caller will use: public for clients, internal for the worker.
- **`ResponseContentDisposition`:** overrides the response header and requires a signed request. Use it for the download file name.
