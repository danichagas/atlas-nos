import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Patch, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
import type { AuthenticatedUser } from '../common/types/authenticated-user.type.js';
import { CreatePresignedUrlDto, PresignedUrlResponseDto } from '../storage/dto/presigned-url.dto.js';
import { AuthService } from './auth.service.js';
import { AuthResponseDto, UserProfileDto } from './dto/auth-response.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { UpdateAvatarDto } from './dto/update-avatar.dto.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post('register')
  @ApiOperation({ summary: 'Cadastra um novo usuário e retorna um Access Token JWT' })
  @ApiCreatedResponse({ type: AuthResponseDto })
  @ApiConflictResponse({ description: 'E-mail já cadastrado' })
  @ApiTooManyRequestsResponse({ description: 'Limite de tentativas excedido' })
  register(@Body() dto: RegisterDto): Promise<AuthResponseDto> {
    return this.authService.register(dto);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Autentica o usuário com e-mail e senha e retorna um Access Token JWT' })
  @ApiOkResponse({ type: AuthResponseDto })
  @ApiUnauthorizedResponse({ description: 'Credenciais inválidas' })
  @ApiTooManyRequestsResponse({ description: 'Limite de tentativas excedido' })
  login(@Body() dto: LoginDto): Promise<AuthResponseDto> {
    return this.authService.login(dto);
  }

  @ApiBearerAuth()
  @Get('me')
  @ApiOperation({ summary: 'Retorna os dados do usuário autenticado' })
  @ApiOkResponse({ type: UserProfileDto })
  @ApiUnauthorizedResponse({ description: 'Token ausente ou inválido' })
  me(@CurrentUser() user: AuthenticatedUser): Promise<UserProfileDto> {
    return this.authService.resolveUserProfile(user);
  }

  @ApiBearerAuth()
  @Patch('me')
  @ApiOperation({ summary: 'Atualiza o nome de usuário e/ou apelido do usuário autenticado' })
  @ApiOkResponse({ type: UserProfileDto })
  @ApiUnauthorizedResponse({ description: 'Token ausente ou inválido' })
  updateProfile(@CurrentUser('id') userId: string, @Body() dto: UpdateProfileDto): Promise<UserProfileDto> {
    return this.authService.updateProfile(userId, dto);
  }

  @ApiBearerAuth()
  @Delete('me')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Exclui permanentemente a conta do usuário autenticado' })
  @ApiOkResponse({ description: 'Conta excluída com sucesso' })
  @ApiUnauthorizedResponse({ description: 'Token ausente ou inválido' })
  deleteAccount(@CurrentUser('id') userId: string): Promise<{ deleted: true }> {
    return this.authService.deleteAccount(userId);
  }

  @ApiBearerAuth()
  @Post('me/avatar/presigned-url')
  @ApiOperation({ summary: 'Gera Presigned PUT URL para upload de foto de perfil do usuário autenticado' })
  @ApiCreatedResponse({ type: PresignedUrlResponseDto })
  createAvatarPresignedUrl(
    @CurrentUser('id') userId: string,
    @Body() dto: CreatePresignedUrlDto,
  ): Promise<PresignedUrlResponseDto> {
    return this.authService.createAvatarUploadUrl(userId, dto);
  }

  @ApiBearerAuth()
  @Patch('me/avatar')
  @ApiOperation({ summary: 'Processa em WebP 256x256 e salva a nova foto de perfil do usuário' })
  @ApiOkResponse({ type: UserProfileDto })
  updateAvatar(@CurrentUser('id') userId: string, @Body() dto: UpdateAvatarDto): Promise<UserProfileDto> {
    return this.authService.updateAvatar(userId, dto);
  }

  @ApiBearerAuth()
  @Delete('me/avatar')
  @ApiOperation({ summary: 'Remove a foto de perfil do usuário autenticado' })
  @ApiOkResponse({ type: UserProfileDto })
  removeAvatar(@CurrentUser('id') userId: string): Promise<UserProfileDto> {
    return this.authService.removeAvatar(userId);
  }
}
