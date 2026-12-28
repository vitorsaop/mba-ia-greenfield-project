import { Injectable, Logger } from '@nestjs/common';
import {
  ProcessingQueueUnavailableException,
  UploadIncompleteException,
} from '../common/exceptions/domain.exception';
import {
  MultipartStorage,
  type UploadedPart,
  UploadNotFoundError,
} from '../storage/multipart-storage';
import { VideoJobPublisher } from '../video-queue/video-job-publisher';
import type { CompletedUploadDto } from './dto/completed-upload.dto';
import { type Video, VideoStatus } from './entities/video.entity';
import { splitIntoParts } from './file-parts.util';
import {
  toMultipartUpload,
  UploadProgressService,
} from './upload-progress.service';
import { VideoAccessService } from './video-access.service';
import { VideosRepository } from './videos.repository';

@Injectable()
export class UploadCompletionService {
  private readonly logger = new Logger(UploadCompletionService.name);

  constructor(
    private readonly videosRepository: VideosRepository,
    private readonly videoAccess: VideoAccessService,
    private readonly uploadProgress: UploadProgressService,
    private readonly multipartStorage: MultipartStorage,
    private readonly jobPublisher: VideoJobPublisher,
  ) {}

  /** Pode ser repetido em qualquer ponto de falha. */
  async complete(
    publicId: string,
    userId: string,
  ): Promise<CompletedUploadDto> {
    let video = await this.videoAccess.getOwned(publicId, userId);
    if (video.status === VideoStatus.DRAFT) {
      await this.assembleFile(video);
      // O status muda antes da publicação: na ordem inversa, o worker poderia
      // receber o job de um rascunho e descartá-lo.
      await this.videosRepository.transition(
        video.id,
        VideoStatus.DRAFT,
        VideoStatus.PROCESSING,
        { upload_id: null },
      );
      video = await this.videoAccess.getOwned(publicId, userId);
    }
    if (video.status === VideoStatus.PROCESSING) {
      await this.publishJob(video.id);
    }
    return { public_id: video.public_id, status: video.status };
  }

  private async assembleFile(video: Video): Promise<void> {
    const progress = await this.uploadProgress.getProgress(video);
    if (progress.assembled) {
      return;
    }
    if (!hasAllParts(video.file_size, progress.parts)) {
      throw new UploadIncompleteException();
    }
    try {
      await this.multipartStorage.complete(
        toMultipartUpload(video),
        progress.parts,
      );
    } catch (error) {
      if (!(error instanceof UploadNotFoundError)) {
        throw error;
      }
      // Outra chamada pode ter montado o arquivo; se não montou, isto falha.
      await this.uploadProgress.getProgress(video);
    }
  }

  private async publishJob(videoId: string): Promise<void> {
    try {
      await this.jobPublisher.publish(videoId);
    } catch (error) {
      this.logger.error(`Could not publish the job of ${videoId}`, error);
      throw new ProcessingQueueUnavailableException();
    }
  }
}

function hasAllParts(fileSize: number, uploaded: UploadedPart[]): boolean {
  const sizes = new Map(uploaded.map((part) => [part.partNumber, part.size]));
  return splitIntoParts(fileSize).every(
    ({ partNumber, size }) => sizes.get(partNumber) === size,
  );
}
