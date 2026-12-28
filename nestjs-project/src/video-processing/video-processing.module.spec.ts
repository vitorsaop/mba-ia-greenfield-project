import { createFeatureTestModule } from '../test/videos';
import { VideoProcessingModule } from './video-processing.module';
import { VideoProcessingService } from './video-processing.service';

describe('VideoProcessingModule', () => {
  it('should compile and provide the processing service', async () => {
    const module = await createFeatureTestModule(VideoProcessingModule);

    expect(module.get(VideoProcessingService)).toBeInstanceOf(
      VideoProcessingService,
    );
    await module.close();
  });
});
