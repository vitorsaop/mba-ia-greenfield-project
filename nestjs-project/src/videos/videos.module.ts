import { Module } from '@nestjs/common';
import { ChannelsModule } from '../channels/channels.module';
import { StorageModule } from '../storage/storage.module';
import { VideoQueueModule } from '../video-queue/video-queue.module';
import { UploadCompletionService } from './upload-completion.service';
import { UploadProgressService } from './upload-progress.service';
import { VideoAccessService } from './video-access.service';
import { VideoDataModule } from './video-data.module';
import { VideoPlaybackService } from './video-playback.service';
import { VideoUploadService } from './video-upload.service';
import { VideoUploadsController } from './video-uploads.controller';
import { VideosController } from './videos.controller';

@Module({
  imports: [ChannelsModule, StorageModule, VideoDataModule, VideoQueueModule],
  controllers: [VideoUploadsController, VideosController],
  providers: [
    UploadCompletionService,
    UploadProgressService,
    VideoAccessService,
    VideoPlaybackService,
    VideoUploadService,
  ],
})
export class VideosModule {}
