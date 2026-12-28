import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { StorageModule } from '../storage/storage.module';
import { VideoQueueModule } from '../video-queue/video-queue.module';
import { VideoDataModule } from '../videos/video-data.module';
import { VideoProcessingConsumer } from './video-processing.consumer';
import { VideoProcessingService } from './video-processing.service';

@Module({
  imports: [MediaModule, StorageModule, VideoDataModule, VideoQueueModule],
  providers: [VideoProcessingConsumer, VideoProcessingService],
})
export class VideoProcessingModule {}
