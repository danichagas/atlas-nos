import { ApiProperty } from '@nestjs/swagger';

export class UserProfileDto {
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

  @ApiProperty({ type: String, format: 'uuid', nullable: true, example: null })
  coupleId!: string | null;

  @ApiProperty()
  createdAt!: Date;
}

export class AuthResponseDto {
  @ApiProperty({ description: 'JWT Access Token (Bearer)' })
  accessToken!: string;

  @ApiProperty({ type: () => UserProfileDto })
  user!: UserProfileDto;
}
