import { randomUUID } from 'node:crypto';
import type { TestingModule } from '@nestjs/testing';
import { createStorageTestModule, deleteObject } from '../test/storage';
import { ObjectStorage } from './object-storage';

const CONTENT = Buffer.from('0123456789'.repeat(50));

describe('S3ObjectStorage (integration)', () => {
  let module: TestingModule;
  let storage: ObjectStorage;
  let key: string;

  beforeAll(async () => {
    module = await createStorageTestModule();
    storage = module.get(ObjectStorage);
  });

  afterAll(async () => {
    await module.close();
  });

  beforeEach(async () => {
    key = `tests/${randomUUID()}`;
    await storage.put(key, CONTENT, 'video/mp4');
  });

  afterEach(async () => {
    await deleteObject(module, key);
  });

  it('should return the object size', async () => {
    expect(await storage.getSize(key)).toBe(CONTENT.length);
  });

  it('should return null as the size of a missing object', async () => {
    expect(await storage.getSize(`tests/${randomUUID()}`)).toBeNull();
  });

  it('should serve a byte range from a signed URL', async () => {
    const url = await storage.signPublicUrl(key, { expiresInSeconds: 60 });

    const response = await fetch(url, { headers: { Range: 'bytes=0-99' } });
    const body = Buffer.from(await response.arrayBuffer());

    expect(response.status).toBe(206);
    expect(response.headers.get('content-type')).toBe('video/mp4');
    expect(body).toEqual(CONTENT.subarray(0, 100));
  });

  it('should serve the internal URL without a download header', async () => {
    const response = await fetch(await storage.signInternalUrl(key, 60));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toBeNull();
  });

  it('should keep the original file name on download', async () => {
    const url = await storage.signPublicUrl(key, {
      expiresInSeconds: 60,
      downloadFileName: 'férias "2026".mp4',
    });

    const header = (await fetch(url)).headers.get('content-disposition') ?? '';
    const encodedName = header.split("filename*=UTF-8''")[1];

    expect(header).toMatch(/^attachment;/);
    expect(decodeURIComponent(encodedName)).toBe('férias "2026".mp4');
  });
});
