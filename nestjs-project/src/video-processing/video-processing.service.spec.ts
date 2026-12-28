import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  InvalidMediaError,
  type MediaMetadata,
  MediaProcessor,
} from '../media/media-processor';
import { ObjectStorage } from '../storage/object-storage';
import {
  type Video,
  VideoFailureReason,
  VideoStatus,
} from '../videos/entities/video.entity';
import { VideosRepository } from '../videos/videos.repository';
import { VideoProcessingService } from './video-processing.service';

const VIDEO_ID = 'video-id';
const VIDEO_KEY = `videos/${VIDEO_ID}/original`;
const THUMBNAIL_KEY = `videos/${VIDEO_ID}/thumbnail.jpg`;
const SOURCE_URL = 'http://storage/video';
const THUMBNAIL = Buffer.from('jpeg');

const METADATA: MediaMetadata = {
  durationSeconds: 50,
  width: 1920,
  height: 1080,
  videoCodec: 'h264',
  audioCodec: 'aac',
  containerFormat: 'mov,mp4',
  bitRate: 1_000_000,
};

describe('VideoProcessingService', () => {
  const videosRepository = {
    findById: jest.fn<Promise<Video | null>, [string]>(),
    transition: jest.fn<
      ReturnType<VideosRepository['transition']>,
      Parameters<VideosRepository['transition']>
    >(),
  };
  const mediaProcessor = {
    readMetadata: jest.fn<Promise<MediaMetadata>, [string]>(),
    captureFrame: jest.fn<Promise<Buffer>, [string, number]>(),
  };
  const objectStorage = {
    signInternalUrl: jest.fn<Promise<string>, [string, number]>(),
    put: jest.fn<Promise<void>, [string, Buffer, string]>(),
  };
  let service: VideoProcessingService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        VideoProcessingService,
        { provide: VideosRepository, useValue: videosRepository },
        { provide: MediaProcessor, useValue: mediaProcessor },
        { provide: ObjectStorage, useValue: objectStorage },
      ],
    }).compile();
    service = module.get(VideoProcessingService);
  });

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    mockStatus(VideoStatus.PROCESSING);
    objectStorage.signInternalUrl.mockResolvedValue(SOURCE_URL);
    mediaProcessor.readMetadata.mockResolvedValue(METADATA);
    mediaProcessor.captureFrame.mockResolvedValue(THUMBNAIL);
  });

  function mockStatus(status: VideoStatus): void {
    videosRepository.findById.mockResolvedValue({
      id: VIDEO_ID,
      status,
      video_key: VIDEO_KEY,
    } as Video);
  }

  describe('process', () => {
    it('should save the metadata and the thumbnail together with the ready status', async () => {
      await service.process(VIDEO_ID);

      expect(objectStorage.put).toHaveBeenCalledWith(
        THUMBNAIL_KEY,
        THUMBNAIL,
        'image/jpeg',
      );
      expect(videosRepository.transition.mock.calls).toEqual([
        [
          VIDEO_ID,
          VideoStatus.PROCESSING,
          VideoStatus.READY,
          {
            thumbnail_key: THUMBNAIL_KEY,
            duration_seconds: 50,
            width: 1920,
            height: 1080,
            video_codec: 'h264',
            audio_codec: 'aac',
            container_format: 'mov,mp4',
            bit_rate: 1_000_000,
          },
        ],
      ]);
    });

    it.each([
      [50, 5],
      [null, 0],
    ])(
      'should capture the frame of a video of %p seconds at second %d',
      async (durationSeconds, second) => {
        mediaProcessor.readMetadata.mockResolvedValue({
          ...METADATA,
          durationSeconds,
        });

        await service.process(VIDEO_ID);

        expect(mediaProcessor.captureFrame).toHaveBeenCalledWith(
          SOURCE_URL,
          second,
        );
      },
    );

    it.each(['readMetadata', 'captureFrame'] as const)(
      'should fail the video, without an error, when %s finds an invalid file',
      async (step) => {
        mediaProcessor[step].mockRejectedValue(new InvalidMediaError('broken'));

        await service.process(VIDEO_ID);

        expect(videosRepository.transition.mock.calls).toEqual([
          [
            VIDEO_ID,
            VideoStatus.PROCESSING,
            VideoStatus.FAILED,
            { failure_reason: VideoFailureReason.INVALID_MEDIA },
          ],
        ]);
      },
    );

    it.each([
      ['the media cannot be read', mediaProcessor.readMetadata],
      ['the thumbnail cannot be saved', objectStorage.put],
    ])(
      'should keep the status and report the error when %s',
      async (_case, step: jest.Mock) => {
        step.mockRejectedValue(new Error('storage down'));

        await expect(service.process(VIDEO_ID)).rejects.toThrow('storage down');
        expect(videosRepository.transition).not.toHaveBeenCalled();
      },
    );

    it('should ignore a video that does not exist', async () => {
      videosRepository.findById.mockResolvedValue(null);

      await service.process(VIDEO_ID);

      expect(mediaProcessor.readMetadata).not.toHaveBeenCalled();
      expect(videosRepository.transition).not.toHaveBeenCalled();
    });

    it.each([VideoStatus.DRAFT, VideoStatus.READY, VideoStatus.FAILED])(
      'should ignore a %s video',
      async (status) => {
        mockStatus(status);

        await service.process(VIDEO_ID);

        expect(mediaProcessor.readMetadata).not.toHaveBeenCalled();
        expect(videosRepository.transition).not.toHaveBeenCalled();
      },
    );
  });

  describe('markAsFailed', () => {
    it('should fail only a video still in processing', async () => {
      await service.markAsFailed(VIDEO_ID);

      expect(videosRepository.transition.mock.calls).toEqual([
        [
          VIDEO_ID,
          VideoStatus.PROCESSING,
          VideoStatus.FAILED,
          { failure_reason: VideoFailureReason.PROCESSING_FAILED },
        ],
      ]);
    });
  });
});
