import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { isPgUniqueViolationOnColumn } from '../common/database/unique-violation.util';
import { Video, type VideoStatus } from './entities/video.entity';
import { generatePublicId } from './public-id.util';

const MAX_INSERT_ATTEMPTS = 5;
const PUBLIC_ID_COLUMN = 'public_id';

export type NewVideo = Pick<
  Video,
  | 'id'
  | 'channel_id'
  | 'title'
  | 'file_name'
  | 'content_type'
  | 'file_size'
  | 'upload_id'
  | 'video_key'
>;

export type VideoChanges = Partial<
  Omit<Video, 'id' | 'status' | 'channel' | 'created_at' | 'updated_at'>
>;

@Injectable()
export class VideosRepository {
  constructor(
    @InjectRepository(Video) private readonly repository: Repository<Video>,
  ) {}

  async findById(id: string): Promise<Video | null> {
    return this.repository.findOneBy({ id });
  }

  async findByPublicId(publicId: string): Promise<Video | null> {
    return this.repository.findOne({
      where: { public_id: publicId },
      relations: { channel: true },
    });
  }

  /** Inclui `upload_id`, que as demais consultas deixam de fora. */
  async findWithUploadByPublicId(publicId: string): Promise<Video | null> {
    return this.repository
      .createQueryBuilder('video')
      .innerJoinAndSelect('video.channel', 'channel')
      .addSelect('video.upload_id')
      .where('video.public_id = :publicId', { publicId })
      .getOne();
  }

  async insertWithUniquePublicId(newVideo: NewVideo): Promise<Video> {
    for (let attempt = 1; attempt <= MAX_INSERT_ATTEMPTS; attempt++) {
      const video = this.repository.create({
        ...newVideo,
        public_id: generatePublicId(),
      });
      try {
        await this.repository.insert(video);
        return video;
      } catch (error) {
        if (!isPgUniqueViolationOnColumn(error, PUBLIC_ID_COLUMN)) {
          throw error;
        }
      }
    }
    throw new Error('Could not generate a unique public id');
  }

  /**
   * Muda o status só se o atual ainda for `from`. Devolve falso quando outra
   * operação chegou antes.
   */
  async transition(
    id: string,
    from: VideoStatus,
    to: VideoStatus,
    changes: VideoChanges = {},
  ): Promise<boolean> {
    const { affected } = await this.repository.update(
      { id, status: from },
      { ...changes, status: to },
    );
    return affected === 1;
  }
}
