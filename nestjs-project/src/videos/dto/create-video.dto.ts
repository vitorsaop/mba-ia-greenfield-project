import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { MAX_FILE_SIZE } from '../videos.constants';

export class CreateVideoDto {
  /** Original file name, used again on download. */
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  file_name: string;

  /** File size in bytes, up to 10 GiB. */
  @IsInt()
  @Min(1)
  @Max(MAX_FILE_SIZE)
  file_size: number;

  /** Media type of the file. Only `video/*` is accepted. */
  @IsString()
  @MaxLength(100)
  @Matches(/^video\/[\w.+-]+$/)
  content_type: string;

  /** Defaults to the file name without its extension. */
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title?: string;
}
