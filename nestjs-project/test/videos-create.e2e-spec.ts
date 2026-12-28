import request from 'supertest';
import { DataSource, type Repository } from 'typeorm';
import type { CreatedVideoDto } from '../src/videos/dto/created-video.dto';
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
import { buildCreateVideoBody, postVideo } from './support/video-upload';

const TEN_GIB = 10_737_418_240;

describe('videos-create', () => {
  let app: TestApp;
  let videos: Repository<Video>;
  let user: AuthenticatedUser;

  beforeAll(async () => {
    app = await createTestApp();
    videos = app.get(DataSource).getRepository(Video);
  });

  beforeEach(async () => {
    await resetTestApp(app);
    user = await createAuthenticatedUser(app);
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  // 1. Iniciar o upload

  it("should create a draft in the user's channel", async () => {
    const res = await postVideo(
      app,
      user,
      buildCreateVideoBody({ file_size: 1_048_576, title: 'Férias' }),
    ).expect(201);

    const created = res.body as CreatedVideoDto;
    expect(created).toEqual({
      public_id: expect.stringMatching(/^[\w-]{11}$/) as string,
      title: 'Férias',
      status: 'draft',
      part_size: 67_108_864,
      part_count: 1,
    });
    expect(
      await videos.findOneBy({ public_id: created.public_id }),
    ).toMatchObject({
      status: VideoStatus.DRAFT,
      channel_id: user.channel.id,
    });
  });

  it('should use the file name without the extension as the default title', async () => {
    const res = await postVideo(
      app,
      user,
      buildCreateVideoBody({ file_name: 'minhas.ferias.mp4' }),
    ).expect(201);

    expect((res.body as CreatedVideoDto).title).toBe('minhas.ferias');
  });

  // 2. Validar os dados do arquivo

  it('should accept files of up to 10 GiB', async () => {
    const accepted = await postVideo(
      app,
      user,
      buildCreateVideoBody({ file_size: TEN_GIB }),
    ).expect(201);
    const refused = await postVideo(
      app,
      user,
      buildCreateVideoBody({ file_size: TEN_GIB + 1 }),
    ).expect(400);

    expect(accepted.body).toMatchObject({ part_count: 160 });
    expect(refused.body).toMatchObject({ error: 'VALIDATION_ERROR' });
    expect(await videos.count()).toBe(1);
  });

  it('should refuse a content type that is not video', async () => {
    const res = await postVideo(
      app,
      user,
      buildCreateVideoBody({ content_type: 'text/html' }),
    ).expect(400);

    expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR' });
    expect(await videos.count()).toBe(0);
  });

  // 3. Proteger a rota

  it('should require an access token', async () => {
    await request(app.getHttpServer())
      .post('/videos')
      .send(buildCreateVideoBody())
      .expect(401);

    expect(await videos.count()).toBe(0);
  });

  it('should have its own rate limit, without changing the one of the auth routes', async () => {
    await postVideo(app, user).expect(201);
    for (let call = 2; call <= 120; call++) {
      await postVideo(app, user, {}).expect(400);
    }
    await postVideo(app, user).expect(429);

    const forgotPassword = () =>
      request(app.getHttpServer())
        .post('/auth/forgot-password')
        .send({ email: 'nobody@example.com' });
    for (let call = 1; call <= 10; call++) {
      await forgotPassword().expect(204);
    }
    await forgotPassword().expect(429);
  });
});
