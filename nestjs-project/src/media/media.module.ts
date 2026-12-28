import { Module } from '@nestjs/common';
import { FfmpegMediaProcessor } from './ffmpeg-media-processor';
import { MediaProcessor } from './media-processor';

@Module({
  providers: [{ provide: MediaProcessor, useClass: FfmpegMediaProcessor }],
  exports: [MediaProcessor],
})
export class MediaModule {}
