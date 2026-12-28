import request from 'supertest';
import { DataSource } from 'typeorm';
import type { PartUrlsDto } from '../src/videos/dto/part-urls.dto';
import { Video, VideoStatus } from '../src/videos/entities/video.entity';
import {
  type AuthenticatedUser,
  createAuthenticatedUser,
} from './support/authenticated-user';
import {
  closeTestApp,
  createTestApp,
  resetTestApp,
  type TestApp,
} from './support/test-app';
import {
  postPartUrls,
  startUpload,
  TWO_PARTS_FILE_SIZE,
} from './support/video-upload';

describe('videos-upload-part-urls', () => {
  let app: TestApp;
  let owner: AuthenticatedUser;
  let publicId: string;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetTestApp(app);
    owner = await createAuthenticatedUser(app);
    const { public_id } = await startUpload(app, owner, TWO_PARTS_FILE_SIZE);
    publicId = public_id;
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  // 1. Obter URLs para enviar as partes

  it('should return URLs that accept the parts straight in the storage', async () => {
    const res = await postPartUrls(app, owner, publicId, [1, 2]).expect(200);

    const { parts, expires_in } = res.body as PartUrlsDto;
    expect(expires_in).toBe(3600);
    expect(parts.map(({ part_number }) => part_number)).toEqual([1, 2]);

    const response = await fetch(parts[1].url, {
      method: 'PUT',
      body: Buffer.from('final'),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('etag')).toBeTruthy();
  });

  it('should refuse a part number out of range', async () => {
    const res = await postPartUrls(app, owner, publicId, [1, 3]).expect(400);

    expect(res.body).toMatchObject({ error: 'INVALID_PART_NUMBER' });
  });

  it.each([
    ['too many parts', Array.from({ length: 51 }, (_, index) => index + 1)],
    ['repeated parts', [1, 1]],
  ])('should refuse %s', async (_case, partNumbers) => {
    const res = await postPartUrls(app, owner, publicId, partNumbers).expect(
      400,
    );

    expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR' });
  });

  // 2. Restringir ao dono e ao rascunho

  it('should serve only the owner', async () => {
    const other = await createAuthenticatedUser(app);

    const res = await postPartUrls(app, other, publicId, [1]).expect(403);
    expect(res.body).toMatchObject({ error: 'VIDEO_OWNERSHIP_REQUIRED' });

    await request(app.getHttpServer())
      .post(`/videos/${publicId}/upload/part-urls`)
      .send({ part_numbers: [1] })
      .expect(401);
  });

  it('should refuse an upload that was already completed', async () => {
    await app
      .get(DataSource)
      .getRepository(Video)
      .update({ public_id: publicId }, { status: VideoStatus.PROCESSING });

    const res = await postPartUrls(app, owner, publicId, [1]).expect(409);

    expect(res.body).toMatchObject({ error: 'UPLOAD_ALREADY_COMPLETED' });
  });
});
