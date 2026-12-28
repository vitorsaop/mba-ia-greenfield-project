import { Injectable } from '@nestjs/common';
import { UploadExpiredException } from '../common/exceptions/domain.exception';
import {
  MultipartStorage,
  type MultipartUpload,
  type UploadedPart,
  UploadNotFoundError,
} from '../storage/multipart-storage';
import { ObjectStorage } from '../storage/object-storage';
import type { Video } from './entities/video.entity';

/** Partes já recebidas, ou `assembled` se o arquivo final já foi montado. */
export type UploadProgress =
  | { assembled: true }
  | { assembled: false; parts: UploadedPart[] };

export function toMultipartUpload(
  video: Pick<Video, 'video_key' | 'upload_id'>,
): MultipartUpload {
  // Todo rascunho tem upload_id; ele só é apagado na mudança de status.
  return { key: video.video_key, uploadId: video.upload_id! };
}

@Injectable()
export class UploadProgressService {
  constructor(
    private readonly multipartStorage: MultipartStorage,
    private readonly objectStorage: ObjectStorage,
  ) {}

  async getProgress(video: Video): Promise<UploadProgress> {
    try {
      const parts = await this.multipartStorage.listParts(
        toMultipartUpload(video),
      );
      return { assembled: false, parts };
    } catch (error) {
      if (!(error instanceof UploadNotFoundError)) {
        throw error;
      }
      await this.requireAssembledFile(video);
      return { assembled: true };
    }
  }

  private async requireAssembledFile(video: Video): Promise<void> {
    const size = await this.objectStorage.getSize(video.video_key);
    if (size !== video.file_size) {
      throw new UploadExpiredException();
    }
  }
}
