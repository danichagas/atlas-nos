import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsOptional, IsString, IsUrl, MaxLength, MinLength, ValidateIf } from 'class-validator';

export class RegisterDto {
  @ApiProperty({ example: 'Daniel Chagas', minLength: 2, maxLength: 60 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @IsNotEmpty()
  @MinLength(2, { message: 'O nome de usuário deve ter pelo menos 2 caracteres' })
  @MaxLength(60, { message: 'O nome de usuário deve ter no máximo 60 caracteres' })
  name!: string;

  @ApiPropertyOptional({
    example: 'Dani',
    nullable: true,
    minLength: 2,
    maxLength: 60,
    description: 'Apelido carinhoso (como seu amor te chama)',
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

  @ApiProperty({ example: 'daniel@example.com', maxLength: 254 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ example: 'StrongPass123!', minLength: 8, maxLength: 72 })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  password!: string;

  @ApiPropertyOptional({ example: 'https://example.com/avatar.jpg', maxLength: 2048 })
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true }, { message: 'avatarUrl deve ser uma URL HTTPS válida' })
  @MaxLength(2048)
  avatarUrl?: string;
}
