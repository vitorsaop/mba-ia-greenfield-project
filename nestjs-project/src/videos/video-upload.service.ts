import { randomUUID } from 'node:crypto';
import { parse } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { ChannelsService } from '../channels/channels.service';
import {
  ChannelNotFoundException,
  InvalidPartNumberException,
  UploadAlreadyCompletedException,
} from '../common/exceptions/domain.exception';
import {
  MultipartStorage,
  type MultipartUpload,
} from '../storage/multipart-storage';
import type { CreateVideoDto } from './dto/create-video.dto';
import type { CreatedVideoDto } from './dto/created-video.dto';
import type { PartUrlDto, PartUrlsDto } from './dto/part-urls.dto';
import type { UploadedPartDto, UploadStatusDto } from './dto/upload-status.dto';
import { type Video, VideoStatus } from './entities/video.entity';
import { countParts, type FilePart, splitIntoParts } from './file-parts.util';
import {
  toMultipartUpload,
  UploadProgressService,
} from './upload-progress.service';
import { VideoAccessService } from './video-access.service';
import { PART_SIZE, PART_URL_EXPIRES_IN_SECONDS } from './videos.constants';
import { type NewVideo, VideosRepository } from './videos.repository';

@Injectable()
export class VideoUploadService {
  private readonly logger = new Logger(VideoUploadService.name);

  constructor(
    private readonly channelsService: ChannelsService,
    private readonly videosRepository: VideosRepository,
    private readonly videoAccess: VideoAccessService,
    private readonly uploadProgress: UploadProgressService,
    private readonly multipartStorage: MultipartStorage,
  ) {}

  async start(userId: string, dto: CreateVideoDto): Promise<CreatedVideoDto> {
    const channel = await this.channelsService.findByUserId(userId);
    if (!channel) {
      throw new ChannelNotFoundException();
    }

    const id = randomUUID();
    const key = `videos/${id}/original`;
    const uploadId = await this.multipartStorage.start(key, dto.content_type);
    const video = await this.insertDraft({
      id,
      channel_id: channel.id,
      title: dto.title ?? titleFromFileName(dto.file_name),
      file_name: dto.file_name,
      content_type: dto.content_type,
      file_size: dto.file_size,
      upload_id: uploadId,
      video_key: key,
    });
    return toCreatedVideo(video);
  }

  async createPartUrls(
    publicId: string,
    userId: string,
    partNumbers: number[],
  ): Promise<PartUrlsDto> {
    const video = await this.videoAccess.getOwned(publicId, userId);
    if (video.status !== VideoStatus.DRAFT) {
      throw new UploadAlreadyCompletedException();
    }
    if (Math.max(...partNumbers) > countParts(video.file_size)) {
      throw new InvalidPartNumberException();
    }

    const upload = toMultipartUpload(video);
    return {
      parts: await Promise.all(
        partNumbers.map((partNumber) => this.signPart(upload, partNumber)),
      ),
      expires_in: PART_URL_EXPIRES_IN_SECONDS,
    };
  }

  async getUpload(publicId: string, userId: string): Promise<UploadStatusDto> {
    const video = await this.videoAccess.getOwned(publicId, userId);
    return {
      ...toCreatedVideo(video),
      failure_reason: video.failure_reason,
      uploaded_parts: await this.listUploadedParts(video),
    };
  }

  private async insertDraft(newVideo: NewVideo): Promise<Video> {
    try {
      return await this.videosRepository.insertWithUniquePublicId(newVideo);
    } catch (error) {
      await this.discardUpload(toMultipartUpload(newVideo));
      throw error;
    }
  }

  private async discardUpload(upload: MultipartUpload): Promise<void> {
    try {
      await this.multipartStorage.abort(upload);
    } catch (error) {
      // Quem chama relança o erro original, que é o que interessa ao cliente.
      this.logger.error(`Could not abort the upload of ${upload.key}`, error);
    }
  }

  private async signPart(
    upload: MultipartUpload,
    partNumber: number,
  ): Promise<PartUrlDto> {
    const url = await this.multipartStorage.signPartUrl(
      upload,
      partNumber,
      PART_URL_EXPIRES_IN_SECONDS,
    );
    return { part_number: partNumber, url };
  }

  private async listUploadedParts(video: Video): Promise<UploadedPartDto[]> {
    if (video.status !== VideoStatus.DRAFT) {
      return [];
    }
    const progress = await this.uploadProgress.getProgress(video);
    const parts: FilePart[] = progress.assembled
      ? splitIntoParts(video.file_size)
      : progress.parts;
    return parts.map(({ partNumber, size }) => ({
      part_number: partNumber,
      size,
    }));
  }
}

function titleFromFileName(fileName: string): string {
  return parse(fileName).name || fileName;
}

function toCreatedVideo(video: Video): CreatedVideoDto {
  return {
    public_id: video.public_id,
    title: video.title,
    status: video.status,
    part_size: PART_SIZE,
    part_count: countParts(video.file_size),
  };
}
