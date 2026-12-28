import { ApiProperty } from '@nestjs/swagger';

export class VideoChannelDto {
  @ApiProperty({ example: 'Canal da Ana' })
  name: string;

  @ApiProperty({ example: 'ana' })
  nickname: string;
}

export class VideoDetailsDto {
  @ApiProperty({ example: 'dQw4w9WgXcQ' })
  public_id: string;

  @ApiProperty({ example: 'Férias' })
  title: string;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Null when the file does not inform it',
    example: 12.5,
  })
  duration_seconds: number | null;

  @ApiProperty({ example: 1920 })
  width: number;

  @ApiProperty({ example: 1080 })
  height: number;

  @ApiProperty({ description: 'Size in bytes', example: 67108864 })
  file_size: number;

  @ApiProperty({
    description: 'Signed URL, valid for 1 hour',
    format: 'uri',
  })
  thumbnail_url: string;

  @ApiProperty({ type: VideoChannelDto })
  channel: VideoChannelDto;

  @ApiProperty()
  created_at: Date;
}
