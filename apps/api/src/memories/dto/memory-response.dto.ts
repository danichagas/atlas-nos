import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MediaStatus, MemoryType } from '../../generated/prisma/enums.js';

export class MemoryMediaItemResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'image/jpeg' })
  mimeType!: string;

  @ApiProperty({ enum: MediaStatus, example: MediaStatus.PROCESSED })
  status!: MediaStatus;

  @ApiProperty({ description: 'Presigned GET URL temporária da mídia original' })
  originalUrl!: string;

  @ApiProperty({ type: String, nullable: true, description: 'URL pública da thumbnail em WebP (quando processada)' })
  thumbnailUrl!: string | null;

  @ApiProperty({ example: 50, minimum: 0, maximum: 100 })
  positionX!: number;

  @ApiProperty({ example: 50, minimum: 0, maximum: 100 })
  positionY!: number;

  @ApiProperty({ example: 1, minimum: 1, maximum: 2 })
  zoom!: number;
}

export class MemoryAuthorResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Daniel Chagas' })
  name!: string;

  @ApiProperty({ type: String, nullable: true, example: 'Dani' })
  nickname!: string | null;

  @ApiProperty({ type: String, nullable: true, example: null })
  avatarUrl!: string | null;
}

export class MemoryItemResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: MemoryType })
  type!: MemoryType;

  @ApiProperty({ example: 'Carta para nosso aniversário' })
  title!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Sempre null enquanto a cápsula estiver trancada' })
  content!: string | null;

  @ApiProperty({ example: -23.55052 })
  lat!: number;

  @ApiProperty({ example: -46.633308 })
  lng!: number;

  @ApiPropertyOptional({ format: 'uuid' })
  coupleId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  authorId?: string;

  @ApiPropertyOptional({ type: () => MemoryAuthorResponseDto })
  author?: MemoryAuthorResponseDto;

  @ApiPropertyOptional({ type: String, nullable: true })
  placeName?: string | null;

  @ApiPropertyOptional({ type: Date })
  memoryDate?: Date;

  @ApiProperty({ type: Date, nullable: true })
  unlockAt!: Date | null;

  @ApiProperty({ type: Number, nullable: true })
  unlockRadiusMeters!: number | null;

  @ApiProperty({ example: false })
  isUnlocked!: boolean;

  @ApiPropertyOptional({ type: Date, nullable: true })
  unlockedAt?: Date | null;

  @ApiPropertyOptional({ type: Date })
  createdAt?: Date;

  @ApiProperty({
    type: () => [MemoryMediaItemResponseDto],
    description: 'Sempre [] enquanto a cápsula estiver trancada',
  })
  media!: MemoryMediaItemResponseDto[];
}
