import { Controller, Get, Header, Param, Redirect } from '@nestjs/common';
import {
  ApiOperation,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../auth/decorators/public.decorator';
import { ApiErrorEnvelope } from '../common/openapi/api-error-envelope.dto';
import { VideoDetailsDto } from './dto/video-details.dto';
import { VideoPlaybackService } from './video-playback.service';
import { VIDEO_THROTTLE } from './videos.constants';

@ApiTags('videos')
@Throttle(VIDEO_THROTTLE)
@Controller('videos')
export class VideosController {
  constructor(private readonly videoPlaybackService: VideoPlaybackService) {}

  @Public()
  @Get(':publicId')
  @ApiOperation({
    summary: 'Get a processed video',
    description: 'Public data of a video, for anyone who has the link.',
  })
  @ApiResponse({
    status: 200,
    description: 'Video details',
    type: VideoDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 409,
    description: 'Video not processed yet',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async getDetails(
    @Param('publicId') publicId: string,
  ): Promise<VideoDetailsDto> {
    return this.videoPlaybackService.getDetails(publicId);
  }

  @Public()
  @Get(':publicId/stream')
  @Redirect()
  // A URL assinada vence, então o navegador não pode guardar o redirecionamento.
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Watch a video',
    description:
      'Redirects to a signed storage URL, valid for 4 hours, that accepts Range requests.',
  })
  @ApiResponse({
    status: 302,
    description: 'Redirect to the video file',
    headers: {
      Location: {
        description: 'Signed URL of the video file',
        schema: { type: 'string', format: 'uri' },
      },
    },
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 409,
    description: 'Video not processed yet',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async stream(@Param('publicId') publicId: string): Promise<{ url: string }> {
    return { url: await this.videoPlaybackService.getStreamUrl(publicId) };
  }

  @Public()
  @Get(':publicId/download')
  @Redirect()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Download a video',
    description:
      'Redirects to a signed storage URL, valid for 1 hour, that downloads the original file.',
  })
  @ApiResponse({
    status: 302,
    description: 'Redirect to the video file',
    headers: {
      Location: {
        description: 'Signed URL of the video file',
        schema: { type: 'string', format: 'uri' },
      },
    },
  })
  @ApiResponse({
    status: 404,
    description: 'Video not found',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 409,
    description: 'Video not processed yet',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests',
    schema: { $ref: getSchemaPath(ApiErrorEnvelope) },
  })
  async download(
    @Param('publicId') publicId: string,
  ): Promise<{ url: string }> {
    return { url: await this.videoPlaybackService.getDownloadUrl(publicId) };
  }
}
