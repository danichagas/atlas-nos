import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { ALLOWED_MEDIA_MIME_TYPES, type AllowedMediaMimeType } from '../storage.constants.js';

export class CreatePresignedUrlDto {
  @ApiProperty({ example: 'sunset-beach.jpg', maxLength: 255 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  filename!: string;

  @ApiProperty({ enum: ALLOWED_MEDIA_MIME_TYPES, example: 'image/jpeg' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsIn(ALLOWED_MEDIA_MIME_TYPES, {
    message: 'mimeType deve ser um de: image/jpeg, image/png, image/webp',
  })
  mimeType!: AllowedMediaMimeType;
}

export class PresignedUrlResponseDto {
  @ApiProperty({ description: 'Presigned PUT URL temporária válida por 5 minutos' })
  uploadUrl!: string;

  @ApiProperty({ example: 'originals/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg' })
  fileKey!: string;

  @ApiProperty({ example: 300, description: 'Tempo de validade da URL em segundos' })
  expiresIn!: number;
}
