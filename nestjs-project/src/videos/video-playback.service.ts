import { Injectable } from '@nestjs/common';
import { ObjectStorage } from '../storage/object-storage';
import type { VideoDetailsDto } from './dto/video-details.dto';
import { VideoAccessService } from './video-access.service';
import {
  DOWNLOAD_URL_EXPIRES_IN_SECONDS,
  STREAM_URL_EXPIRES_IN_SECONDS,
  THUMBNAIL_URL_EXPIRES_IN_SECONDS,
} from './videos.constants';

@Injectable()
export class VideoPlaybackService {
  constructor(
    private readonly videoAccess: VideoAccessService,
    private readonly objectStorage: ObjectStorage,
  ) {}

  async getDetails(publicId: string): Promise<VideoDetailsDto> {
    const video = await this.videoAccess.getReady(publicId);
    // O processamento só libera o vídeo com dimensões e thumbnail gravadas.
    const thumbnailUrl = await this.objectStorage.signPublicUrl(
      video.thumbnail_key!,
      { expiresInSeconds: THUMBNAIL_URL_EXPIRES_IN_SECONDS },
    );
    return {
      public_id: video.public_id,
      title: video.title,
      duration_seconds: video.duration_seconds,
      width: video.width!,
      height: video.height!,
      file_size: video.file_size,
      thumbnail_url: thumbnailUrl,
      channel: { name: video.channel.name, nickname: video.channel.nickname },
      created_at: video.created_at,
    };
  }

  async getStreamUrl(publicId: string): Promise<string> {
    const video = await this.videoAccess.getReady(publicId);
    return this.objectStorage.signPublicUrl(video.video_key, {
      expiresInSeconds: STREAM_URL_EXPIRES_IN_SECONDS,
    });
  }

  async getDownloadUrl(publicId: string): Promise<string> {
    const video = await this.videoAccess.getReady(publicId);
    return this.objectStorage.signPublicUrl(video.video_key, {
      expiresInSeconds: DOWNLOAD_URL_EXPIRES_IN_SECONDS,
      downloadFileName: video.file_name,
    });
  }
}
