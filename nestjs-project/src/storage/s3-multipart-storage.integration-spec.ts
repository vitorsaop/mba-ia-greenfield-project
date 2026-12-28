import { randomUUID } from 'node:crypto';
import type { TestingModule } from '@nestjs/testing';
import {
  abortUpload,
  createStorageTestModule,
  deleteObject,
  MIN_PART_SIZE,
} from '../test/storage';
import {
  MultipartStorage,
  type MultipartUpload,
  UploadNotFoundError,
} from './multipart-storage';
import { ObjectStorage } from './object-storage';

const URL_TTL_SECONDS = 60;

describe('S3MultipartStorage (integration)', () => {
  let module: TestingModule;
  let storage: MultipartStorage;
  let upload: MultipartUpload;

  beforeAll(async () => {
    module = await createStorageTestModule();
    storage = module.get(MultipartStorage);
  });

  afterAll(async () => {
    await module.close();
  });

  beforeEach(async () => {
    const key = `tests/${randomUUID()}`;
    upload = { key, uploadId: await storage.start(key, 'video/mp4') };
  });

  afterEach(async () => {
    await abortUpload(module, upload);
    await deleteObject(module, upload.key);
  });

  async function sendPart(partNumber: number, size: number): Promise<Response> {
    const url = await storage.signPartUrl(upload, partNumber, URL_TTL_SECONDS);
    return fetch(url, { method: 'PUT', body: Buffer.alloc(size, partNumber) });
  }

  it('should have no parts right after starting', async () => {
    expect(await storage.listParts(upload)).toEqual([]);
  });

  it('should store a part sent to the signed URL and list its size', async () => {
    const response = await sendPart(1, 1024);

    expect(response.status).toBe(200);
    expect(await storage.listParts(upload)).toEqual([
      { partNumber: 1, size: 1024, etag: response.headers.get('etag') },
    ]);
  });

  it('should join the parts into one object when completed', async () => {
    await sendPart(1, MIN_PART_SIZE);
    await sendPart(2, 1024);

    await storage.complete(upload, await storage.listParts(upload));

    const size = await module.get(ObjectStorage).getSize(upload.key);
    expect(size).toBe(MIN_PART_SIZE + 1024);
  });

  it('should report that a cancelled upload no longer exists', async () => {
    await storage.abort(upload);

    await expect(storage.listParts(upload)).rejects.toThrow(
      UploadNotFoundError,
    );
    await expect(storage.complete(upload, [])).rejects.toThrow();
  });
});
