import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class UpdateAvatarDto {
  @ApiProperty({
    example: 'originals/avatars/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.jpg',
    description: 'fileKey retornado por POST /auth/me/avatar/presigned-url',
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  fileKey!: string;
}
