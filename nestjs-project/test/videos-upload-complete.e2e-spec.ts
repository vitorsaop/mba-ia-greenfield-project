import request from 'supertest';
import { DataSource, type Repository } from 'typeorm';
import {
  purgeVideoQueues,
  receiveMessageBodies,
} from '../src/test/video-queue';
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
  postUploadComplete,
  sendPart,
  startUpload,
  TWO_PARTS_FILE_SIZE,
} from './support/video-upload';

const CONTENT = Buffer.from('conteúdo do vídeo');

describe('videos-upload-complete', () => {
  let app: TestApp;
  let videos: Repository<Video>;
  let owner: AuthenticatedUser;

  beforeAll(async () => {
    app = await createTestApp();
    videos = app.get(DataSource).getRepository(Video);
  });

  beforeEach(async () => {
    await resetTestApp(app);
    await purgeVideoQueues(app);
    owner = await createAuthenticatedUser(app);
  });

  afterAll(async () => {
    await purgeVideoQueues(app);
    await closeTestApp(app);
  });

  async function uploadWholeFile(): Promise<string> {
    const { public_id } = await startUpload(app, owner, CONTENT.length);
    await sendPart(app, owner, public_id, 1, CONTENT);
    return public_id;
  }

  const findVideo = (publicId: string) =>
    videos.findOneByOrFail({ public_id: publicId });

  // 1. Concluir o upload

  it('should send a complete upload to processing', async () => {
    const publicId = await uploadWholeFile();

    const res = await postUploadComplete(app, owner, publicId).expect(202);

    expect(res.body).toEqual({ public_id: publicId, status: 'processing' });
    const video = await findVideo(publicId);
    expect(video.status).toBe(VideoStatus.PROCESSING);
    expect(await receiveMessageBodies(app)).toEqual([
      JSON.stringify({ videoId: video.id }),
    ]);
  });

  it('should refuse an upload with a missing part', async () => {
    const { public_id } = await startUpload(app, owner, TWO_PARTS_FILE_SIZE);
    await sendPart(app, owner, public_id, 2, Buffer.from('final'));

    const res = await postUploadComplete(app, owner, public_id).expect(409);

    expect(res.body).toMatchObject({ error: 'UPLOAD_INCOMPLETE' });
    expect((await findVideo(public_id)).status).toBe(VideoStatus.DRAFT);
    expect(await receiveMessageBodies(app)).toEqual([]);
  });

  it('should accept the same call again', async () => {
    const publicId = await uploadWholeFile();

    for (let call = 1; call <= 2; call++) {
      const res = await postUploadComplete(app, owner, publicId).expect(202);
      expect(res.body).toMatchObject({ status: 'processing' });
    }
  });

  // 2. Restringir ao dono

  it('should serve only the owner', async () => {
    const publicId = await uploadWholeFile();
    const other = await createAuthenticatedUser(app);

    const res = await postUploadComplete(app, other, publicId).expect(403);

    expect(res.body).toMatchObject({ error: 'VIDEO_OWNERSHIP_REQUIRED' });
    expect((await findVideo(publicId)).status).toBe(VideoStatus.DRAFT);
  });

  it('should require an access token', async () => {
    const publicId = await uploadWholeFile();

    await request(app.getHttpServer())
      .post(`/videos/${publicId}/upload/complete`)
      .expect(401);

    expect((await findVideo(publicId)).status).toBe(VideoStatus.DRAFT);
  });
});
