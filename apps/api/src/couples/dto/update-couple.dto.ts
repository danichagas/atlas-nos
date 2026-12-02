import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsDateString, IsNotEmpty, IsOptional, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';

export class UpdateCoupleDto {
  @ApiPropertyOptional({ example: 'Daniel e Marcelly', minLength: 2, maxLength: 80 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @IsNotEmpty()
  @MinLength(2, { message: 'O nome do casal deve ter pelo menos 2 caracteres' })
  @MaxLength(80, { message: 'O nome do casal deve ter no máximo 80 caracteres' })
  name?: string;

  @ApiPropertyOptional({
    example: '2024-06-12',
    nullable: true,
    description: 'Data de início / aniversário do casal (ISO 8601 ou YYYY-MM-DD, ou null para limpar)',
  })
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
  @IsDateString({}, { message: 'Informe uma data válida no formato AAAA-MM-DD' })
  anniversaryDate?: string | null;
}
