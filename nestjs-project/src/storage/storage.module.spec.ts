import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import storageConfig from '../config/storage.config';
import { MultipartStorage } from './multipart-storage';
import { ObjectStorage } from './object-storage';
import { StorageModule } from './storage.module';

const INTERNAL_ENDPOINT = 'http://internal.test:9000';
const PUBLIC_ENDPOINT = 'https://public.test';
const upload = { key: 'videos/1/original', uploadId: 'upload-1' };

describe('StorageModule', () => {
  let module: TestingModule;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [storageConfig] }),
        StorageModule,
      ],
    })
      .overrideProvider(storageConfig.KEY)
      .useValue({
        bucket: 'videos',
        endpoint: INTERNAL_ENDPOINT,
        publicEndpoint: PUBLIC_ENDPOINT,
      })
      .compile();
  });

  afterAll(async () => {
    await module.close();
  });

  it('should sign the URLs given to clients with the public address', async () => {
    const partUrl = await module
      .get(MultipartStorage)
      .signPartUrl(upload, 1, 60);
    const objectUrl = await module
      .get(ObjectStorage)
      .signPublicUrl(upload.key, { expiresInSeconds: 60 });

    expect(new URL(partUrl).origin).toBe(PUBLIC_ENDPOINT);
    expect(new URL(objectUrl).origin).toBe(PUBLIC_ENDPOINT);
  });

  it('should sign the URLs used by the worker with the internal address', async () => {
    const url = await module.get(ObjectStorage).signInternalUrl(upload.key, 60);

    expect(new URL(url).origin).toBe(INTERNAL_ENDPOINT);
    expect(new URL(url).searchParams.get('X-Amz-Expires')).toBe('60');
  });
});
