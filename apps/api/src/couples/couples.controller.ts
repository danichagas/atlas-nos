import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Patch, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequireCouple } from '../common/guards/couple-isolation.guard.js';
import type { AuthenticatedUser } from '../common/types/authenticated-user.type.js';
import { CouplesService } from './couples.service.js';
import { CoupleMeResponseDto, CoupleResponseDto } from './dto/couple-response.dto.js';
import { CreateCoupleDto } from './dto/create-couple.dto.js';
import { JoinCoupleDto } from './dto/join-couple.dto.js';
import { UpdateCoupleDto } from './dto/update-couple.dto.js';

@ApiTags('Couples')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Token ausente ou inválido' })
@Controller('couples')
export class CouplesController {
  constructor(private readonly couplesService: CouplesService) {}

  @Post()
  @ApiOperation({ summary: 'Cria um casal para o usuário autenticado e gera o inviteCode de 6 caracteres' })
  @ApiCreatedResponse({ type: CoupleResponseDto })
  @ApiConflictResponse({ description: 'Usuário já pertence a um casal' })
  create(@CurrentUser('id') userId: string, @Body() dto: CreateCoupleDto): Promise<CoupleResponseDto> {
    return this.couplesService.create(userId, dto);
  }

  @Throttle({ default: { ttl: 60_000, limit: 8 } })
  @Post('join')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Vincula o usuário autenticado a um casal existente via inviteCode (máx. 2 membros)' })
  @ApiOkResponse({ type: CoupleResponseDto })
  @ApiNotFoundResponse({ description: 'Código de convite inválido' })
  @ApiConflictResponse({ description: 'Usuário já possui casal ou o casal já atingiu 2 membros' })
  @ApiTooManyRequestsResponse({ description: 'Limite de tentativas de convite excedido' })
  join(@CurrentUser('id') userId: string, @Body() dto: JoinCoupleDto): Promise<CoupleResponseDto> {
    return this.couplesService.join(userId, dto);
  }

  @RequireCouple()
  @Get('me')
  @ApiOperation({ summary: 'Retorna dados do casal do usuário logado, membros e estatísticas de memórias/cápsulas' })
  @ApiOkResponse({ type: CoupleMeResponseDto })
  getMe(@CurrentUser() user: AuthenticatedUser): Promise<CoupleMeResponseDto> {
    return this.couplesService.getMyCouple(user);
  }

  @RequireCouple()
  @Patch('me')
  @ApiOperation({ summary: 'Atualiza o nome e/ou a data de início/aniversário do espaço do casal' })
  @ApiOkResponse({ type: CoupleMeResponseDto })
  updateMe(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateCoupleDto): Promise<CoupleMeResponseDto> {
    return this.couplesService.updateMyCouple(user, dto);
  }

  @RequireCouple()
  @Delete('me')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Encerra o perfil do casal, apaga memórias/cápsulas/mídias e desvincula ambos os usuários',
  })
  @ApiOkResponse({ description: 'Perfil do casal encerrado com sucesso' })
  deleteMe(@CurrentUser() user: AuthenticatedUser): Promise<{ deleted: true }> {
    return this.couplesService.deleteMyCouple(user);
  }
}
