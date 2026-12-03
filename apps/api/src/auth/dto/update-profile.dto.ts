import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';

export class UpdateProfileDto {
  @ApiPropertyOptional({ example: 'Daniel Chagas', minLength: 2, maxLength: 60 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @IsNotEmpty()
  @MinLength(2, { message: 'O nome de usuário deve ter pelo menos 2 caracteres' })
  @MaxLength(60, { message: 'O nome de usuário deve ter no máximo 60 caracteres' })
  name?: string;

  @ApiPropertyOptional({
    example: 'Dani',
    nullable: true,
    minLength: 2,
    maxLength: 60,
    description: 'Apelido carinhoso (como seu amor te chama), ou null para limpar',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === null) return null;
    if (typeof value === 'string') {
      const trimmed = value.trim().replace(/\s+/g, ' ');
      return trimmed.length === 0 ? null : trimmed;
    }
    return value;
  })
  @ValidateIf((_obj, value) => value !== null && value !== undefined)
  @IsString()
  @MinLength(2, { message: 'O apelido deve ter pelo menos 2 caracteres' })
  @MaxLength(60, { message: 'O apelido deve ter no máximo 60 caracteres' })
  nickname?: string | null;
}
