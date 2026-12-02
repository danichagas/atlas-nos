import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateCoupleDto {
  @ApiProperty({ example: 'Daniel e Marcelly', minLength: 2, maxLength: 80 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @IsNotEmpty()
  @MinLength(2, { message: 'O nome do casal deve ter pelo menos 2 caracteres' })
  @MaxLength(80, { message: 'O nome do casal deve ter no máximo 80 caracteres' })
  name!: string;
}
