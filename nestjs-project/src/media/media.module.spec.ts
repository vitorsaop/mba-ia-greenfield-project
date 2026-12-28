import { Test } from '@nestjs/testing';
import { FfmpegMediaProcessor } from './ffmpeg-media-processor';
import { MediaProcessor } from './media-processor';
import { MediaModule } from './media.module';

describe('MediaModule', () => {
  it('should provide the FFmpeg processor through the contract', async () => {
    const module = await Test.createTestingModule({
      imports: [MediaModule],
    }).compile();

    expect(module.get(MediaProcessor)).toBeInstanceOf(FfmpegMediaProcessor);
  });
});
