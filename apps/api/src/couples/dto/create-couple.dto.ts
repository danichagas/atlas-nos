import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsDateString, IsNotEmpty, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CreateCoupleDto {
  @ApiProperty({ example: 'Daniel & Maria', minLength: 2, maxLength: 100 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @ApiPropertyOptional({ example: '2024-06-12T00:00:00.000Z', description: 'Data de aniversário do casal (ISO 8601)' })
  @IsOptional()
  @IsDateString()
  anniversaryDate?: string;
}
