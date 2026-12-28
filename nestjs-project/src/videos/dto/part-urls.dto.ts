import { ApiProperty } from '@nestjs/swagger';

export class PartUrlDto {
  @ApiProperty({ example: 1 })
  part_number: number;

  @ApiProperty({
    description: 'Send the content of the part to this URL with PUT',
    format: 'uri',
  })
  url: string;
}

export class PartUrlsDto {
  @ApiProperty({ type: [PartUrlDto] })
  parts: PartUrlDto[];

  @ApiProperty({ description: 'Validity in seconds', example: 3600 })
  expires_in: number;
}
