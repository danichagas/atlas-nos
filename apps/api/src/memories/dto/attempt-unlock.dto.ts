import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, Max, Min } from 'class-validator';

export class AttemptUnlockDto {
  @ApiProperty({ example: -23.55052, minimum: -90, maximum: 90, description: 'Latitude atual do usuário' })
  @IsNumber()
  @Min(-90)
  @Max(90)
  currentLat!: number;

  @ApiProperty({ example: -46.633308, minimum: -180, maximum: 180, description: 'Longitude atual do usuário' })
  @IsNumber()
  @Min(-180)
  @Max(180)
  currentLng!: number;
}
