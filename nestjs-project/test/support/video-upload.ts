import request from 'supertest';
import { waitUntil } from '../../src/test/wait-until';
import type { CreateVideoDto } from '../../src/videos/dto/create-video.dto';
import type { CreatedVideoDto } from '../../src/videos/dto/created-video.dto';
import type { PartUrlsDto } from '../../src/videos/dto/part-urls.dto';
import type { UploadStatusDto } from '../../src/videos/dto/upload-status.dto';
import { VideoStatus } from '../../src/videos/entities/video.entity';
import { PART_SIZE } from '../../src/videos/videos.constants';
import type { AuthenticatedUser } from './authenticated-user';
import type { TestApp } from './test-app';

/** Arquivo de duas partes, com só 5 bytes na segunda. */
export const TWO_PARTS_FILE_SIZE = PART_SIZE + 5;

export function buildCreateVideoBody(
  overrides: Partial<CreateVideoDto> = {},
): CreateVideoDto {
  return {
    file_name: 'ferias.mp4',
    file_size: 1024,
    content_type: 'video/mp4',
    ...overrides,
  };
}

export function postVideo(
  app: TestApp,
  user: AuthenticatedUser,
  body: Partial<CreateVideoDto> = buildCreateVideoBody(),
): request.Test {
  return request(app.getHttpServer())
    .post('/videos')
    .set('Authorization', user.authorization)
    .send(body);
}

export async function startUpload(
  app: TestApp,
  user: AuthenticatedUser,
  fileSize: number,
): Promise<CreatedVideoDto> {
  const res = await postVideo(
    app,
    user,
    buildCreateVideoBody({ file_size: fileSize }),
  ).expect(201);
  return res.body as CreatedVideoDto;
}

export function postPartUrls(
  app: TestApp,
  user: AuthenticatedUser,
  publicId: string,
  partNumbers: number[],
): request.Test {
  return request(app.getHttpServer())
    .post(`/videos/${publicId}/upload/part-urls`)
    .set('Authorization', user.authorization)
    .send({ part_numbers: partNumbers });
}

/** Envia a parte direto ao storage, como faz o cliente. */
export async function sendPart(
  app: TestApp,
  user: AuthenticatedUser,
  publicId: string,
  partNumber: number,
  content: Buffer<ArrayBuffer>,
): Promise<Response> {
  const res = await postPartUrls(app, user, publicId, [partNumber]).expect(200);
  const [{ url }] = (res.body as PartUrlsDto).parts;
  return fetch(url, { method: 'PUT', body: content });
}

/** Divide o arquivo e envia as partes informadas, uma por vez. */
export async function sendParts(
  app: TestApp,
  user: AuthenticatedUser,
  publicId: string,
  content: Buffer<ArrayBuffer>,
  partNumbers: number[],
): Promise<void> {
  for (const partNumber of partNumbers) {
    const start = (partNumber - 1) * PART_SIZE;
    const part = content.subarray(start, start + PART_SIZE);
    const { status } = await sendPart(app, user, publicId, partNumber, part);
    if (status !== 200) {
      throw new Error(`Part ${partNumber} was refused with status ${status}`);
    }
  }
}

export function getUpload(
  app: TestApp,
  user: AuthenticatedUser,
  publicId: string,
): request.Test {
  return request(app.getHttpServer())
    .get(`/videos/${publicId}/upload`)
    .set('Authorization', user.authorization);
}

export function postUploadComplete(
  app: TestApp,
  user: AuthenticatedUser,
  publicId: string,
): request.Test {
  return request(app.getHttpServer())
    .post(`/videos/${publicId}/upload/complete`)
    .set('Authorization', user.authorization);
}

/** Consulta o upload até o worker terminar, como faz o cliente. */
export async function waitForProcessing(
  app: TestApp,
  user: AuthenticatedUser,
  publicId: string,
): Promise<UploadStatusDto> {
  let upload: UploadStatusDto;
  await waitUntil(async () => {
    const res = await getUpload(app, user, publicId).expect(200);
    upload = res.body as UploadStatusDto;
    return upload.status !== VideoStatus.PROCESSING;
  });
  return upload!;
}
