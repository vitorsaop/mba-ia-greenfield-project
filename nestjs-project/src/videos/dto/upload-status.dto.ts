import { ApiProperty } from '@nestjs/swagger';
import { VideoFailureReason } from '../entities/video.entity';
import { CreatedVideoDto } from './created-video.dto';

export class UploadedPartDto {
  @ApiProperty({ example: 1 })
  part_number: number;

  @ApiProperty({ description: 'Size in bytes', example: 67108864 })
  size: number;
}

export class UploadStatusDto extends CreatedVideoDto {
  @ApiProperty({
    enum: VideoFailureReason,
    nullable: true,
    description: 'Why the processing failed',
  })
  failure_reason: VideoFailureReason | null;

  @ApiProperty({
    type: [UploadedPartDto],
    description: 'Parts already received. Empty when the video is not a draft',
  })
  uploaded_parts: UploadedPartDto[];
}
