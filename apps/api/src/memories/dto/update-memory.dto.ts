import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { ALLOWED_MEDIA_MIME_TYPES, type AllowedMediaMimeType } from '../../storage/storage.constants.js';

export class UpdateMemoryMediaDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'ID da mídia já existente nesta memória (para manter a foto e ajustar apenas o enquadramento)',
  })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiPropertyOptional({
    example: 'originals/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg',
    description: 'Novo fileKey retornado por POST /media/presigned-url ao substituir ou adicionar foto',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  fileKey?: string;

  @ApiPropertyOptional({ enum: ALLOWED_MEDIA_MIME_TYPES, example: 'image/jpeg' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsIn(ALLOWED_MEDIA_MIME_TYPES, {
    message: 'mimeType deve ser um de: image/jpeg, image/png, image/webp',
  })
  mimeType?: AllowedMediaMimeType;

  @ApiPropertyOptional({ example: 50, minimum: 0, maximum: 100 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  positionX?: number;

  @ApiPropertyOptional({ example: 50, minimum: 0, maximum: 100 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  positionY?: number;

  @ApiPropertyOptional({ example: 1, minimum: 1, maximum: 2 })
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(2)
  zoom?: number;
}

export class UpdateMemoryDto {
  @ApiPropertyOptional({ example: 'Nosso primeiro pôr do sol na praia', maxLength: 200 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ example: 'O céu ficou completamente dourado.', maxLength: 10000 })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(10_000)
  content?: string;

  @ApiPropertyOptional({ example: -23.55052, minimum: -90, maximum: 90 })
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @ApiPropertyOptional({ example: -46.633308, minimum: -180, maximum: 180 })
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number;

  @ApiPropertyOptional({ example: 'Parque Ibirapuera, São Paulo', nullable: true, maxLength: 255 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === null) return null;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed.length === 0 ? null : trimmed;
    }
    return value;
  })
  @ValidateIf((_obj, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(255)
  placeName?: string | null;

  @ApiPropertyOptional({ example: '2026-06-12T18:30:00.000Z' })
  @IsOptional()
  @IsDateString()
  memoryDate?: string;

  @ApiPropertyOptional({
    example: '2027-06-12T00:00:00.000Z',
    nullable: true,
    description: 'Data mínima de abertura da cápsula (editável enquanto a cápsula estiver trancada)',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === null || value === '') return null;
    return value;
  })
  @ValidateIf((_obj, value) => value !== null && value !== undefined)
  @IsDateString()
  unlockAt?: string | null;

  @ApiPropertyOptional({
    example: 150,
    nullable: true,
    minimum: 1,
    maximum: 100000,
    description: 'Raio presencial em metros para abertura da cápsula (editável enquanto trancada)',
  })
  @IsOptional()
  @ValidateIf((_obj, value) => value !== null && value !== undefined)
  @IsInt()
  @Min(1)
  @Max(100_000)
  unlockRadiusMeters?: number | null;

  @ApiPropertyOptional({ type: () => [UpdateMemoryMediaDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => UpdateMemoryMediaDto)
  media?: UpdateMemoryMediaDto[];

  @ApiPropertyOptional({
    example: false,
    description: 'Quando true, remove todas as mídias existentes desta memória/cápsula desbloqueada',
  })
  @IsOptional()
  @IsBoolean()
  removeMedia?: boolean;
}
