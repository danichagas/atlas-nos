import { ApiProperty } from '@nestjs/swagger';

export class CoupleMemberDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Daniel Silva' })
  name!: string;

  @ApiProperty({ type: String, nullable: true, example: 'Dani' })
  nickname!: string | null;

  @ApiProperty({ example: 'daniel@example.com' })
  email!: string;

  @ApiProperty({ type: String, nullable: true, example: null })
  avatarUrl!: string | null;

  @ApiProperty()
  createdAt!: Date;
}

export class CoupleResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Daniel & Maria' })
  name!: string;

  @ApiProperty({ type: Date, nullable: true, example: '2024-06-12T00:00:00.000Z' })
  anniversaryDate!: Date | null;

  @ApiProperty({ example: 'A7K9P2', minLength: 6, maxLength: 6 })
  inviteCode!: string;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty({ type: () => [CoupleMemberDto] })
  members!: CoupleMemberDto[];
}

export class CoupleStatsDto {
  @ApiProperty({ example: 12, description: 'Total de registros de memórias/cápsulas do casal' })
  totalMemories!: number;

  @ApiProperty({ example: 2, description: 'Total de cápsulas ainda trancadas' })
  lockedCapsules!: number;

  @ApiProperty({ example: 3, description: 'Total de cápsulas já desbloqueadas' })
  unlockedCapsules!: number;
}

export class CoupleMeResponseDto extends CoupleResponseDto {
  @ApiProperty({ type: () => CoupleStatsDto })
  stats!: CoupleStatsDto;
}
