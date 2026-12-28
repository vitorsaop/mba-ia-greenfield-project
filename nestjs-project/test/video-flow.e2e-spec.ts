import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { generateLargeVideo } from '../src/test/media';
import { purgeVideoQueues } from '../src/test/video-queue';
import type { CreatedVideoDto } from '../src/videos/dto/created-video.dto';
import type { UploadStatusDto } from '../src/videos/dto/upload-status.dto';
import type { VideoDetailsDto } from '../src/videos/dto/video-details.dto';
import {
  VideoFailureReason,
  VideoStatus,
} from '../src/videos/entities/video.entity';
import { WorkerModule } from '../src/worker.module';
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
  postUploadComplete,
  sendParts,
  startUpload,
  waitForProcessing,
} from './support/video-upload';

jest.setTimeout(60_000);

describe('video-flow', () => {
  let app: TestApp;
  let worker: TestingModule;
  let owner: AuthenticatedUser;
  let largeVideo: Buffer<ArrayBuffer>;

  beforeAll(async () => {
    largeVideo = await generateLargeVideo();
    app = await createTestApp();
    await purgeVideoQueues(app);
    worker = await Test.createTestingModule({
      imports: [WorkerModule],
    }).compile();
    await worker.init();
  });

  beforeEach(async () => {
    await resetTestApp(app);
    owner = await createAuthenticatedUser(app);
  });

  afterAll(async () => {
    await worker.close();
    await closeTestApp(app);
  });

  const get = (path: string) => request(app.getHttpServer()).get(path);

  async function completeUpload(publicId: string): Promise<void> {
    const res = await postUploadComplete(app, owner, publicId);
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ status: VideoStatus.PROCESSING });
  }

  async function startLargeUpload(): Promise<CreatedVideoDto> {
    const draft = await startUpload(app, owner, largeVideo.length);
    expect(draft).toMatchObject({ status: VideoStatus.DRAFT, part_count: 2 });
    return draft;
  }

  it('should take a video from the upload to being watched and downloaded', async () => {
    const { public_id } = await startLargeUpload();
    await sendParts(app, owner, public_id, largeVideo, [1, 2]);
    await completeUpload(public_id);

    const upload = await waitForProcessing(app, owner, public_id);

    expect(upload).toMatchObject({
      status: VideoStatus.READY,
      failure_reason: null,
    });
    const details = (await get(`/videos/${public_id}`).expect(200))
      .body as VideoDetailsDto;
    expect(details).toMatchObject({
      duration_seconds: 2,
      width: 1920,
      height: 1080,
      file_size: largeVideo.length,
    });
    const thumbnail = await fetch(details.thumbnail_url);
    expect(thumbnail.headers.get('content-type')).toBe('image/jpeg');

    const stream = await get(`/videos/${public_id}/stream`).expect(302);
    const part = await fetch(stream.headers.location, {
      headers: { Range: 'bytes=0-1023' },
    });
    expect(part.status).toBe(206);

    const download = await get(`/videos/${public_id}/download`).expect(302);
    const file = await fetch(download.headers.location);
    // Comparar com `toEqual` um arquivo deste tamanho leva muito mais tempo.
    expect(largeVideo.equals(Buffer.from(await file.arrayBuffer()))).toBe(true);
  });

  it('should resume an interrupted upload by sending only the missing part', async () => {
    const { public_id, part_count } = await startLargeUpload();
    await sendParts(app, owner, public_id, largeVideo, [1]);

    const { uploaded_parts } = (
      await getUpload(app, owner, public_id).expect(200)
    ).body as UploadStatusDto;
    const sent = uploaded_parts.map(({ part_number }) => part_number);
    const missing = Array.from(
      { length: part_count },
      (_, index) => index + 1,
    ).filter((partNumber) => !sent.includes(partNumber));
    expect(missing).toEqual([2]);
    await sendParts(app, owner, public_id, largeVideo, missing);
    await completeUpload(public_id);

    const { status } = await waitForProcessing(app, owner, public_id);
    expect(status).toBe(VideoStatus.READY);
  });

  it('should fail a file that is not a video', async () => {
    const content = Buffer.from('This is a text file, not a video.');
    const { public_id } = await startUpload(app, owner, content.length);
    await sendParts(app, owner, public_id, content, [1]);
    await completeUpload(public_id);

    const upload = await waitForProcessing(app, owner, public_id);

    expect(upload).toMatchObject({
      status: VideoStatus.FAILED,
      failure_reason: VideoFailureReason.INVALID_MEDIA,
    });
    const res = await get(`/videos/${public_id}`);
    expect(res.status).toBe(409);
  });
});
