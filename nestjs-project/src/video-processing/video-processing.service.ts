import { Injectable, Logger } from '@nestjs/common';
import { InvalidMediaError, MediaProcessor } from '../media/media-processor';
import { ObjectStorage } from '../storage/object-storage';
import {
  type Video,
  VideoFailureReason,
  VideoStatus,
} from '../videos/entities/video.entity';
import {
  type VideoChanges,
  VideosRepository,
} from '../videos/videos.repository';

// Cobre com folga o tempo máximo somado do ffprobe e do ffmpeg.
const SOURCE_URL_EXPIRES_IN_SECONDS = 15 * 60;
// Um pouco adiante do início, para fugir de telas pretas de abertura.
const THUMBNAIL_POSITION = 0.1;

@Injectable()
export class VideoProcessingService {
  private readonly logger = new Logger(VideoProcessingService.name);

  constructor(
    private readonly videosRepository: VideosRepository,
    private readonly mediaProcessor: MediaProcessor,
    private readonly objectStorage: ObjectStorage,
  ) {}

  /** Pode ser repetido. Um erro lançado aqui é passageiro: vale tentar de novo. */
  async process(videoId: string): Promise<void> {
    const video = await this.videosRepository.findById(videoId);
    if (video?.status !== VideoStatus.PROCESSING) {
      this.logger.log(`Nothing to process for video ${videoId}`);
      return;
    }
    try {
      const changes = await this.extractMedia(video);
      await this.videosRepository.transition(
        videoId,
        VideoStatus.PROCESSING,
        VideoStatus.READY,
        changes,
      );
      this.logger.log(`Video ${videoId} is ready`);
    } catch (error) {
      if (!(error instanceof InvalidMediaError)) {
        throw error;
      }
      this.logger.warn(`Video ${videoId} was refused: ${error.message}`);
      await this.fail(videoId, VideoFailureReason.INVALID_MEDIA);
    }
  }

  /** Encerra um vídeo cujas tentativas de processamento se esgotaram. */
  async markAsFailed(videoId: string): Promise<void> {
    await this.fail(videoId, VideoFailureReason.PROCESSING_FAILED);
  }

  private async extractMedia(video: Video): Promise<VideoChanges> {
    const url = await this.objectStorage.signInternalUrl(
      video.video_key,
      SOURCE_URL_EXPIRES_IN_SECONDS,
    );
    const metadata = await this.mediaProcessor.readMetadata(url);
    const thumbnail = await this.mediaProcessor.captureFrame(
      url,
      (metadata.durationSeconds ?? 0) * THUMBNAIL_POSITION,
    );
    const thumbnailKey = `videos/${video.id}/thumbnail.jpg`;
    await this.objectStorage.put(thumbnailKey, thumbnail, 'image/jpeg');
    return {
      thumbnail_key: thumbnailKey,
      duration_seconds: metadata.durationSeconds,
      width: metadata.width,
      height: metadata.height,
      video_codec: metadata.videoCodec,
      audio_codec: metadata.audioCodec,
      container_format: metadata.containerFormat,
      bit_rate: metadata.bitRate,
    };
  }

  private async fail(
    videoId: string,
    reason: VideoFailureReason,
  ): Promise<void> {
    await this.videosRepository.transition(
      videoId,
      VideoStatus.PROCESSING,
      VideoStatus.FAILED,
      { failure_reason: reason },
    );
  }
}
