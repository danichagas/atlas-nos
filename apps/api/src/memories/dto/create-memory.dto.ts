import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MemoryType } from '../../generated/prisma/enums.js';
import { ALLOWED_MEDIA_MIME_TYPES, type AllowedMediaMimeType } from '../../storage/storage.constants.js';

export class CreateMemoryMediaDto {
  @ApiProperty({
    example: 'originals/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg',
    description: 'fileKey retornado por POST /media/presigned-url',
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  fileKey!: string;

  @ApiProperty({ enum: ALLOWED_MEDIA_MIME_TYPES, example: 'image/jpeg' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsIn(ALLOWED_MEDIA_MIME_TYPES, {
    message: 'mimeType deve ser um de: image/jpeg, image/png, image/webp',
  })
  mimeType!: AllowedMediaMimeType;

  @ApiPropertyOptional({
    example: 50,
    minimum: 0,
    maximum: 100,
    default: 50,
    description: 'Posição horizontal do enquadramento em porcentagem (0 a 100)',
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  positionX?: number;

  @ApiPropertyOptional({
    example: 50,
    minimum: 0,
    maximum: 100,
    default: 50,
    description: 'Posição vertical do enquadramento em porcentagem (0 a 100)',
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  positionY?: number;

  @ApiPropertyOptional({
    example: 1,
    minimum: 1,
    maximum: 2,
    default: 1,
    description: 'Fator de zoom do enquadramento (1 a 2)',
  })
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(2)
  zoom?: number;
}

export class CreateMemoryDto {
  @ApiProperty({ example: 'Nosso primeiro pôr do sol na praia', maxLength: 200 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @ApiProperty({
    example: 'O céu ficou completamente dourado enquanto caminhávamos pela orla.',
    maxLength: 10000,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(10_000)
  content!: string;

  @ApiProperty({ enum: MemoryType, example: MemoryType.MEMORY })
  @IsEnum(MemoryType)
  type!: MemoryType;

  @ApiProperty({ example: -23.55052, minimum: -90, maximum: 90 })
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat!: number;

  @ApiProperty({ example: -46.633308, minimum: -180, maximum: 180 })
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng!: number;

  @ApiPropertyOptional({ example: 'Parque Ibirapuera, São Paulo', maxLength: 255 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(255)
  placeName?: string;

  @ApiProperty({ example: '2026-06-12T18:30:00.000Z' })
  @IsDateString()
  memoryDate!: string;

  @ApiPropertyOptional({
    example: '2027-06-12T00:00:00.000Z',
    description: 'Data mínima de abertura da cápsula (apenas quando type = CAPSULE)',
  })
  @IsOptional()
  @IsDateString()
  unlockAt?: string;

  @ApiPropertyOptional({
    example: 150,
    minimum: 1,
    maximum: 100000,
    description: 'Raio geográfico em metros para abertura presencial (apenas quando type = CAPSULE)',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000)
  unlockRadiusMeters?: number;

  @ApiPropertyOptional({ type: () => [CreateMemoryMediaDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => CreateMemoryMediaDto)
  media?: CreateMemoryMediaDto[];
}
