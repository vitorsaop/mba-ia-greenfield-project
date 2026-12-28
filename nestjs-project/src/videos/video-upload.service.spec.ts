import { Test } from '@nestjs/testing';
import { ChannelsService } from '../channels/channels.service';
import type { Channel } from '../channels/entities/channel.entity';
import {
  ChannelNotFoundException,
  InvalidPartNumberException,
  UploadAlreadyCompletedException,
  UploadExpiredException,
} from '../common/exceptions/domain.exception';
import {
  MultipartStorage,
  type MultipartUpload,
  type UploadedPart,
  UploadNotFoundError,
} from '../storage/multipart-storage';
import { ObjectStorage } from '../storage/object-storage';
import type { CreateVideoDto } from './dto/create-video.dto';
import {
  type Video,
  VideoFailureReason,
  VideoStatus,
} from './entities/video.entity';
import { UploadProgressService } from './upload-progress.service';
import { VideoAccessService } from './video-access.service';
import { VideoUploadService } from './video-upload.service';
import { PART_SIZE } from './videos.constants';
import { type NewVideo, VideosRepository } from './videos.repository';

const OWNER_ID = 'owner-id';
const PUBLIC_ID = 'abcdefghijk';

describe('VideoUploadService', () => {
  const channelsService = {
    findByUserId: jest.fn<Promise<Channel | null>, [string]>(),
  };
  const videosRepository = {
    insertWithUniquePublicId: jest.fn<Promise<Video>, [NewVideo]>(),
    findWithUploadByPublicId: jest.fn<Promise<Video | null>, [string]>(),
  };
  const multipartStorage = {
    start: jest.fn<Promise<string>, [string, string]>(),
    abort: jest.fn<Promise<void>, [MultipartUpload]>(),
    signPartUrl: jest.fn<Promise<string>, [MultipartUpload, number, number]>(),
    listParts: jest.fn<Promise<UploadedPart[]>, [MultipartUpload]>(),
  };
  const objectStorage = {
    getSize: jest.fn<Promise<number | null>, [string]>(),
  };
  let service: VideoUploadService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        VideoUploadService,
        VideoAccessService,
        UploadProgressService,
        { provide: ChannelsService, useValue: channelsService },
        { provide: VideosRepository, useValue: videosRepository },
        { provide: MultipartStorage, useValue: multipartStorage },
        { provide: ObjectStorage, useValue: objectStorage },
      ],
    }).compile();
    service = module.get(VideoUploadService);
  });

  beforeEach(() => {
    jest.resetAllMocks();
  });

  function mockVideo(overrides: Partial<Video> = {}): void {
    videosRepository.findWithUploadByPublicId.mockResolvedValue({
      public_id: PUBLIC_ID,
      title: 'Férias',
      status: VideoStatus.DRAFT,
      failure_reason: null,
      file_size: PART_SIZE + 5,
      video_key: 'videos/1/original',
      upload_id: 'upload-1',
      channel: { user_id: OWNER_ID },
      ...overrides,
    } as Video);
  }

  describe('start', () => {
    const dto = (overrides: Partial<CreateVideoDto> = {}): CreateVideoDto => ({
      file_name: 'ferias.mp4',
      file_size: 1024,
      content_type: 'video/mp4',
      ...overrides,
    });

    beforeEach(() => {
      channelsService.findByUserId.mockResolvedValue({
        id: 'channel-id',
      } as Channel);
      multipartStorage.start.mockResolvedValue('upload-1');
      videosRepository.insertWithUniquePublicId.mockImplementation((video) =>
        Promise.resolve({
          ...video,
          public_id: PUBLIC_ID,
          status: VideoStatus.DRAFT,
        } as Video),
      );
    });

    it('should keep the title sent by the user', async () => {
      const created = await service.start(OWNER_ID, dto({ title: 'Férias' }));

      expect(created.title).toBe('Férias');
    });

    it.each([
      ['minhas.ferias.mp4', 'minhas.ferias'],
      ['ferias', 'ferias'],
      ['.mp4', '.mp4'],
      ['/', '/'],
    ])('should name an untitled "%s" as "%s"', async (file_name, title) => {
      const created = await service.start(OWNER_ID, dto({ file_name }));

      expect(created.title).toBe(title);
    });

    it('should tell the client how to split the file', async () => {
      const created = await service.start(
        OWNER_ID,
        dto({ file_size: 2 * PART_SIZE + 1 }),
      );

      expect(created).toMatchObject({ part_size: PART_SIZE, part_count: 3 });
    });

    it('should not start an upload for a user without a channel', async () => {
      channelsService.findByUserId.mockResolvedValue(null);

      await expect(service.start(OWNER_ID, dto())).rejects.toThrow(
        ChannelNotFoundException,
      );
      expect(multipartStorage.start).not.toHaveBeenCalled();
    });

    it('should report the original error even when the upload cannot be cancelled', async () => {
      videosRepository.insertWithUniquePublicId.mockRejectedValue(
        new Error('insert failed'),
      );
      multipartStorage.abort.mockRejectedValue(new Error('abort failed'));

      await expect(service.start(OWNER_ID, dto())).rejects.toThrow(
        'insert failed',
      );
    });
  });

  describe('createPartUrls', () => {
    beforeEach(() => {
      multipartStorage.signPartUrl.mockImplementation((_upload, partNumber) =>
        Promise.resolve(`http://storage/part-${partNumber}`),
      );
    });

    it('should return a URL for each requested part, in the same order', async () => {
      mockVideo();

      expect(await service.createPartUrls(PUBLIC_ID, OWNER_ID, [2, 1])).toEqual(
        {
          parts: [
            { part_number: 2, url: 'http://storage/part-2' },
            { part_number: 1, url: 'http://storage/part-1' },
          ],
          expires_in: 3600,
        },
      );
    });

    it('should refuse a part number beyond the end of the file', async () => {
      mockVideo();

      await expect(
        service.createPartUrls(PUBLIC_ID, OWNER_ID, [1, 3]),
      ).rejects.toThrow(InvalidPartNumberException);
      expect(multipartStorage.signPartUrl).not.toHaveBeenCalled();
    });

    it.each([VideoStatus.PROCESSING, VideoStatus.READY, VideoStatus.FAILED])(
      'should refuse a %s video',
      async (status) => {
        mockVideo({ status, upload_id: null });

        await expect(
          service.createPartUrls(PUBLIC_ID, OWNER_ID, [1]),
        ).rejects.toThrow(UploadAlreadyCompletedException);
      },
    );
  });

  describe('getUpload', () => {
    it('should list the parts a draft already has in the storage', async () => {
      mockVideo();
      multipartStorage.listParts.mockResolvedValue([
        { partNumber: 1, size: PART_SIZE, etag: 'etag-1' },
      ]);

      expect(await service.getUpload(PUBLIC_ID, OWNER_ID)).toEqual({
        public_id: PUBLIC_ID,
        title: 'Férias',
        status: VideoStatus.DRAFT,
        failure_reason: null,
        part_size: PART_SIZE,
        part_count: 2,
        uploaded_parts: [{ part_number: 1, size: PART_SIZE }],
      });
    });

    it('should report every part as uploaded when the file is already assembled', async () => {
      mockVideo();
      multipartStorage.listParts.mockRejectedValue(new UploadNotFoundError());
      objectStorage.getSize.mockResolvedValue(PART_SIZE + 5);

      const upload = await service.getUpload(PUBLIC_ID, OWNER_ID);

      expect(upload.uploaded_parts).toEqual([
        { part_number: 1, size: PART_SIZE },
        { part_number: 2, size: 5 },
      ]);
    });

    it('should report an upload the storage has discarded', async () => {
      mockVideo();
      multipartStorage.listParts.mockRejectedValue(new UploadNotFoundError());
      objectStorage.getSize.mockResolvedValue(null);

      await expect(service.getUpload(PUBLIC_ID, OWNER_ID)).rejects.toThrow(
        UploadExpiredException,
      );
    });

    it('should not mistake a storage failure for an expired upload', async () => {
      mockVideo();
      multipartStorage.listParts.mockRejectedValue(new Error('storage down'));

      await expect(service.getUpload(PUBLIC_ID, OWNER_ID)).rejects.toThrow(
        'storage down',
      );
    });

    it.each([
      [VideoStatus.PROCESSING, null],
      [VideoStatus.READY, null],
      [VideoStatus.FAILED, VideoFailureReason.INVALID_MEDIA],
    ])(
      'should not look for the parts of a %s video',
      async (status, failure_reason) => {
        mockVideo({ status, failure_reason, upload_id: null });

        const upload = await service.getUpload(PUBLIC_ID, OWNER_ID);

        expect(upload).toMatchObject({
          status,
          failure_reason,
          uploaded_parts: [],
        });
        expect(multipartStorage.listParts).not.toHaveBeenCalled();
      },
    );
  });
});
