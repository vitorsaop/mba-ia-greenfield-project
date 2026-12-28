import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  ProcessingQueueUnavailableException,
  UploadExpiredException,
  UploadIncompleteException,
} from '../common/exceptions/domain.exception';
import {
  MultipartStorage,
  type MultipartUpload,
  type UploadedPart,
  UploadNotFoundError,
} from '../storage/multipart-storage';
import { ObjectStorage } from '../storage/object-storage';
import { VideoJobPublisher } from '../video-queue/video-job-publisher';
import { type Video, VideoStatus } from './entities/video.entity';
import { UploadCompletionService } from './upload-completion.service';
import { UploadProgressService } from './upload-progress.service';
import { VideoAccessService } from './video-access.service';
import { PART_SIZE } from './videos.constants';
import { VideosRepository } from './videos.repository';

const OWNER_ID = 'owner-id';
const PUBLIC_ID = 'abcdefghijk';
const VIDEO_ID = 'video-id';
const FILE_SIZE = PART_SIZE + 5;

const ALL_PARTS: UploadedPart[] = [
  { partNumber: 1, size: PART_SIZE, etag: 'etag-1' },
  { partNumber: 2, size: 5, etag: 'etag-2' },
];

describe('UploadCompletionService', () => {
  const videosRepository = {
    findWithUploadByPublicId: jest.fn<Promise<Video | null>, [string]>(),
    transition: jest.fn<
      ReturnType<VideosRepository['transition']>,
      Parameters<VideosRepository['transition']>
    >(),
  };
  const multipartStorage = {
    listParts: jest.fn<Promise<UploadedPart[]>, [MultipartUpload]>(),
    complete: jest.fn<Promise<void>, [MultipartUpload, UploadedPart[]]>(),
  };
  const objectStorage = {
    getSize: jest.fn<Promise<number | null>, [string]>(),
  };
  const jobPublisher = { publish: jest.fn<Promise<void>, [string]>() };
  let service: UploadCompletionService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        UploadCompletionService,
        UploadProgressService,
        VideoAccessService,
        { provide: VideosRepository, useValue: videosRepository },
        { provide: MultipartStorage, useValue: multipartStorage },
        { provide: ObjectStorage, useValue: objectStorage },
        { provide: VideoJobPublisher, useValue: jobPublisher },
      ],
    }).compile();
    service = module.get(UploadCompletionService);
  });

  let status: VideoStatus;

  beforeEach(() => {
    jest.resetAllMocks();
    videosRepository.findWithUploadByPublicId.mockImplementation(() =>
      Promise.resolve({
        id: VIDEO_ID,
        public_id: PUBLIC_ID,
        status,
        file_size: FILE_SIZE,
        video_key: 'videos/1/original',
        upload_id: status === VideoStatus.DRAFT ? 'upload-1' : null,
        channel: { user_id: OWNER_ID },
      } as Video),
    );
    videosRepository.transition.mockImplementation((_id, _from, to) => {
      status = to;
      return Promise.resolve(true);
    });
  });

  const complete = () => service.complete(PUBLIC_ID, OWNER_ID);

  describe('when the video is a draft', () => {
    beforeEach(() => {
      status = VideoStatus.DRAFT;
      multipartStorage.listParts.mockResolvedValue(ALL_PARTS);
    });

    it('should publish the job only after the file is assembled and the status saved', async () => {
      const result = await complete();

      expect(result).toEqual({
        public_id: PUBLIC_ID,
        status: VideoStatus.PROCESSING,
      });
      expect(videosRepository.transition).toHaveBeenCalledWith(
        VIDEO_ID,
        VideoStatus.DRAFT,
        VideoStatus.PROCESSING,
        { upload_id: null },
      );
      expect(jobPublisher.publish).toHaveBeenCalledWith(VIDEO_ID);
      const [assembled] = multipartStorage.complete.mock.invocationCallOrder;
      const [saved] = videosRepository.transition.mock.invocationCallOrder;
      const [published] = jobPublisher.publish.mock.invocationCallOrder;
      expect(assembled).toBeLessThan(saved);
      expect(saved).toBeLessThan(published);
    });

    it.each([
      ['is missing', [ALL_PARTS[0]]],
      ['has the wrong size', [ALL_PARTS[0], { ...ALL_PARTS[1], size: 4 }]],
    ])('should refuse the upload when a part %s', async (_case, parts) => {
      multipartStorage.listParts.mockResolvedValue(parts);

      await expect(complete()).rejects.toThrow(UploadIncompleteException);
      expect(multipartStorage.complete).not.toHaveBeenCalled();
      expect(videosRepository.transition).not.toHaveBeenCalled();
      expect(jobPublisher.publish).not.toHaveBeenCalled();
    });

    it('should continue when the file was assembled by a previous attempt', async () => {
      multipartStorage.listParts.mockRejectedValue(new UploadNotFoundError());
      objectStorage.getSize.mockResolvedValue(FILE_SIZE);

      const result = await complete();

      expect(result.status).toBe(VideoStatus.PROCESSING);
      expect(multipartStorage.complete).not.toHaveBeenCalled();
      expect(jobPublisher.publish).toHaveBeenCalledTimes(1);
    });

    it('should continue when another call assembles the file at the same time', async () => {
      multipartStorage.listParts
        .mockResolvedValueOnce(ALL_PARTS)
        .mockRejectedValue(new UploadNotFoundError());
      multipartStorage.complete.mockRejectedValue(new UploadNotFoundError());
      objectStorage.getSize.mockResolvedValue(FILE_SIZE);

      expect((await complete()).status).toBe(VideoStatus.PROCESSING);
    });

    it.each([
      ['does not exist', null],
      ['has another size', FILE_SIZE - 1],
    ])(
      'should report an expired upload when the final file %s',
      async (_case, size) => {
        multipartStorage.listParts.mockRejectedValue(new UploadNotFoundError());
        objectStorage.getSize.mockResolvedValue(size);

        await expect(complete()).rejects.toThrow(UploadExpiredException);
        expect(videosRepository.transition).not.toHaveBeenCalled();
      },
    );

    it('should not hide other storage failures', async () => {
      multipartStorage.complete.mockRejectedValue(new Error('storage down'));

      await expect(complete()).rejects.toThrow('storage down');
      expect(videosRepository.transition).not.toHaveBeenCalled();
    });

    it('should keep the video in processing when the queue is unavailable', async () => {
      jest.spyOn(Logger.prototype, 'error').mockImplementation();
      jobPublisher.publish.mockRejectedValue(new Error('queue down'));

      await expect(complete()).rejects.toThrow(
        ProcessingQueueUnavailableException,
      );
      expect(status).toBe(VideoStatus.PROCESSING);
    });
  });

  it('should publish the job again when the video is already in processing', async () => {
    status = VideoStatus.PROCESSING;

    expect((await complete()).status).toBe(VideoStatus.PROCESSING);
    expect(jobPublisher.publish).toHaveBeenCalledWith(VIDEO_ID);
    expect(videosRepository.transition).not.toHaveBeenCalled();
  });

  it.each([VideoStatus.READY, VideoStatus.FAILED])(
    'should only return the status of a %s video',
    async (finalStatus) => {
      status = finalStatus;

      expect((await complete()).status).toBe(finalStatus);
      expect(jobPublisher.publish).not.toHaveBeenCalled();
      expect(videosRepository.transition).not.toHaveBeenCalled();
    },
  );
});
