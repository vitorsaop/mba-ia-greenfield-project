import {
  VideoNotFoundException,
  VideoNotReadyException,
  VideoOwnershipRequiredException,
} from '../common/exceptions/domain.exception';
import { type Video, VideoStatus } from './entities/video.entity';
import { VideoAccessService } from './video-access.service';
import type { VideosRepository } from './videos.repository';

const OWNER_ID = 'owner-id';
const PUBLIC_ID = 'abcdefghijk';

describe('VideoAccessService', () => {
  const findByPublicId = jest.fn<Promise<Video | null>, [string]>();
  const findWithUploadByPublicId = jest.fn<Promise<Video | null>, [string]>();
  const service = new VideoAccessService({
    findByPublicId,
    findWithUploadByPublicId,
  } as unknown as VideosRepository);

  const video = (status: VideoStatus) =>
    ({ status, channel: { user_id: OWNER_ID } }) as Video;

  describe('getOwned', () => {
    it.each(Object.values(VideoStatus))(
      'should return a %s video to its owner',
      async (status) => {
        findWithUploadByPublicId.mockResolvedValue(video(status));

        const result = await service.getOwned(PUBLIC_ID, OWNER_ID);

        expect(result.status).toBe(status);
      },
    );

    it('should refuse another user', async () => {
      findWithUploadByPublicId.mockResolvedValue(video(VideoStatus.READY));

      await expect(service.getOwned(PUBLIC_ID, 'other-id')).rejects.toThrow(
        VideoOwnershipRequiredException,
      );
    });

    it('should report a missing video', async () => {
      findWithUploadByPublicId.mockResolvedValue(null);

      await expect(service.getOwned(PUBLIC_ID, OWNER_ID)).rejects.toThrow(
        VideoNotFoundException,
      );
    });
  });

  describe('getReady', () => {
    it('should return a ready video', async () => {
      const ready = video(VideoStatus.READY);
      findByPublicId.mockResolvedValue(ready);

      expect(await service.getReady(PUBLIC_ID)).toBe(ready);
    });

    it.each([VideoStatus.DRAFT, VideoStatus.PROCESSING, VideoStatus.FAILED])(
      'should refuse a %s video',
      async (status) => {
        findByPublicId.mockResolvedValue(video(status));

        await expect(service.getReady(PUBLIC_ID)).rejects.toThrow(
          VideoNotReadyException,
        );
      },
    );

    it('should report a missing video', async () => {
      findByPublicId.mockResolvedValue(null);

      await expect(service.getReady(PUBLIC_ID)).rejects.toThrow(
        VideoNotFoundException,
      );
    });
  });
});
