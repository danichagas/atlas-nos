import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ALLOWED_MEDIA_MIME_TYPES, type AllowedMediaMimeType, MAX_MEDIA_FILE_BYTES } from '../storage.constants.js';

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

  @ApiPropertyOptional({
    example: 1_500_000,
    minimum: 1,
    maximum: MAX_MEDIA_FILE_BYTES,
    description: 'Tamanho do arquivo em bytes (máx. 10 MB para memórias, 5 MB para avatar)',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_MEDIA_FILE_BYTES, { message: 'O arquivo excede o tamanho máximo permitido de 10 MB' })
  fileSize?: number;
}

export class PresignedUrlResponseDto {
  @ApiProperty({ description: 'Presigned PUT URL temporária válida por 5 minutos' })
  uploadUrl!: string;

  @ApiProperty({ example: 'originals/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg' })
  fileKey!: string;

  @ApiProperty({ example: 300, description: 'Tempo de validade da URL em segundos' })
  expiresIn!: number;
}
