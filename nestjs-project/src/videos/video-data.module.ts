import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Video } from './entities/video.entity';
import { VideosRepository } from './videos.repository';

/** Acesso aos dados de vídeo, compartilhado entre a API e o worker. */
@Module({
  imports: [TypeOrmModule.forFeature([Video])],
  providers: [VideosRepository],
  exports: [VideosRepository],
})
export class VideoDataModule {}
