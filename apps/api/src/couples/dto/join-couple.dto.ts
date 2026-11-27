import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length, Matches } from 'class-validator';

export class JoinCoupleDto {
  @ApiProperty({ example: 'A7K9P2', minLength: 6, maxLength: 6, description: 'Código alfanumérico de 6 caracteres' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Length(6, 6)
  @Matches(/^[A-Z0-9]{6}$/, { message: 'inviteCode deve conter exatamente 6 caracteres alfanuméricos' })
  inviteCode!: string;
}
