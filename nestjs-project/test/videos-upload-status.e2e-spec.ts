import request from 'supertest';
import { DataSource, type Repository } from 'typeorm';
import { MultipartStorage } from '../src/storage/multipart-storage';
import { createVideo } from '../src/test/videos';
import {
  Video,
  VideoFailureReason,
  VideoStatus,
} from '../src/videos/entities/video.entity';
import { toMultipartUpload } from '../src/videos/upload-progress.service';
import { PART_SIZE } from '../src/videos/videos.constants';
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
  getUpload,
  sendPart,
  startUpload,
  TWO_PARTS_FILE_SIZE,
} from './support/video-upload';

describe('videos-upload-status', () => {
  let app: TestApp;
  let videos: Repository<Video>;
  let owner: AuthenticatedUser;

  beforeAll(async () => {
    app = await createTestApp();
    videos = app.get(DataSource).getRepository(Video);
  });

  beforeEach(async () => {
    await resetTestApp(app);
    owner = await createAuthenticatedUser(app);
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  // 1. Acompanhar o upload e o processamento

  it('should list only the parts already sent', async () => {
    const { public_id } = await startUpload(app, owner, TWO_PARTS_FILE_SIZE);
    const sent = await sendPart(
      app,
      owner,
      public_id,
      1,
      Buffer.alloc(PART_SIZE),
    );
    expect(sent.status).toBe(200);

    const res = await getUpload(app, owner, public_id).expect(200);

    expect(res.body).toMatchObject({
      status: 'draft',
      failure_reason: null,
      part_count: 2,
      uploaded_parts: [{ part_number: 1, size: 67_108_864 }],
    });
  });

  it('should tell why a video failed', async () => {
    const { public_id } = await createVideo(
      app.get(DataSource),
      owner.channel,
      {
        status: VideoStatus.FAILED,
        failure_reason: VideoFailureReason.INVALID_MEDIA,
        upload_id: null,
      },
    );

    const res = await getUpload(app, owner, public_id).expect(200);

    expect(res.body).toMatchObject({
      status: 'failed',
      failure_reason: 'INVALID_MEDIA',
      uploaded_parts: [],
    });
  });

  it('should report an expired upload', async () => {
    const { public_id } = await startUpload(app, owner, TWO_PARTS_FILE_SIZE);
    const draft = await videos.findOneOrFail({
      where: { public_id },
      select: { video_key: true, upload_id: true },
    });
    await app.get(MultipartStorage).abort(toMultipartUpload(draft));

    const res = await getUpload(app, owner, public_id).expect(409);

    expect(res.body).toMatchObject({ error: 'UPLOAD_EXPIRED' });
  });

  // 2. Restringir ao dono

  it('should serve only the owner', async () => {
    const { public_id } = await startUpload(app, owner, TWO_PARTS_FILE_SIZE);
    const other = await createAuthenticatedUser(app);

    const res = await getUpload(app, other, public_id).expect(403);
    expect(res.body).toMatchObject({ error: 'VIDEO_OWNERSHIP_REQUIRED' });

    await request(app.getHttpServer())
      .get(`/videos/${public_id}/upload`)
      .expect(401);
  });

  it('should report a missing video', async () => {
    const res = await getUpload(app, owner, 'AAAAAAAAAAA').expect(404);

    expect(res.body).toMatchObject({ error: 'VIDEO_NOT_FOUND' });
  });
});
