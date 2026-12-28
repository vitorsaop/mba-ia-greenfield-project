import { createFeatureTestModule } from '../test/videos';
import { VideoUploadsController } from './video-uploads.controller';
import { VideosController } from './videos.controller';
import { VideosModule } from './videos.module';

describe('VideosModule', () => {
  it('should compile and provide both controllers', async () => {
    const module = await createFeatureTestModule(VideosModule);

    expect(module.get(VideoUploadsController)).toBeInstanceOf(
      VideoUploadsController,
    );
    expect(module.get(VideosController)).toBeInstanceOf(VideosController);
    await module.close();
  });
});
