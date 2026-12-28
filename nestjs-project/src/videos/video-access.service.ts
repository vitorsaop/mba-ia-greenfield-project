import { Injectable } from '@nestjs/common';
import {
  VideoNotFoundException,
  VideoNotReadyException,
  VideoOwnershipRequiredException,
} from '../common/exceptions/domain.exception';
import { type Video, VideoStatus } from './entities/video.entity';
import { VideosRepository } from './videos.repository';

@Injectable()
export class VideoAccessService {
  constructor(private readonly videosRepository: VideosRepository) {}

  /** Vídeo em qualquer status, com os dados do upload, só para o dono. */
  async getOwned(publicId: string, userId: string): Promise<Video> {
    const video =
      await this.videosRepository.findWithUploadByPublicId(publicId);
    if (!video) {
      throw new VideoNotFoundException();
    }
    if (video.channel.user_id !== userId) {
      throw new VideoOwnershipRequiredException();
    }
    return video;
  }

  /** Vídeo já processado, para qualquer pessoa com o link. */
  async getReady(publicId: string): Promise<Video> {
    const video = await this.videosRepository.findByPublicId(publicId);
    if (!video) {
      throw new VideoNotFoundException();
    }
    if (video.status !== VideoStatus.READY) {
      throw new VideoNotReadyException();
    }
    return video;
  }
}
