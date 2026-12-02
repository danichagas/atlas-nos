import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequireCouple } from '../common/guards/couple-isolation.guard.js';
import type { AuthenticatedUser } from '../common/types/authenticated-user.type.js';
import type { LockedCapsuleResponse } from './capsule-security.js';
import { AttemptUnlockDto } from './dto/attempt-unlock.dto.js';
import { CreateMemoryDto } from './dto/create-memory.dto.js';
import { MemoryItemResponseDto } from './dto/memory-response.dto.js';
import { UpdateMemoryDto } from './dto/update-memory.dto.js';
import { MemoriesService } from './memories.service.js';

@ApiTags('Memories')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Token ausente ou inválido' })
@RequireCouple()
@Controller('memories')
export class MemoriesController {
  constructor(private readonly memoriesService: MemoriesService) {}

  @Post()
  @ApiOperation({
    summary: 'Cria uma memória ou cápsula do tempo georreferenciada (PostGIS) e enfileira processamento de mídia',
  })
  @ApiCreatedResponse({ type: MemoryItemResponseDto })
  @ApiBadRequestResponse({ description: 'Dados inválidos ou cápsula sem regra de desbloqueio' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateMemoryDto,
  ): Promise<MemoryItemResponseDto | LockedCapsuleResponse> {
    return this.memoriesService.create(user, dto);
  }

  @Get()
  @ApiOperation({
    summary: 'Lista memórias e cápsulas do casal (cápsulas trancadas omitem content e media)',
  })
  @ApiOkResponse({ type: [MemoryItemResponseDto] })
  findAll(@CurrentUser() user: AuthenticatedUser): Promise<Array<MemoryItemResponseDto | LockedCapsuleResponse>> {
    return this.memoriesService.findAllForCouple(user);
  }

  @Throttle({ default: { ttl: 60_000, limit: 15 } })
  @Post(':id/attempt-unlock')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Tenta desbloquear uma cápsula do tempo validando data e raio geográfico via PostGIS (ST_DWithin)',
  })
  @ApiOkResponse({ type: MemoryItemResponseDto })
  @ApiForbiddenResponse({ description: 'Condições de data ou distância ainda não satisfeitas' })
  @ApiNotFoundResponse({ description: 'Cápsula não encontrada' })
  @ApiTooManyRequestsResponse({ description: 'Limite de tentativas de desbloqueio excedido' })
  attemptUnlock(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AttemptUnlockDto,
  ): Promise<MemoryItemResponseDto | LockedCapsuleResponse> {
    return this.memoriesService.attemptUnlock(user, id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Patch(':id')
  @ApiOperation({
    summary: 'Edita uma memória ou cápsula do tempo do casal respeitando regras de cápsula trancada e mídia',
  })
  @ApiOkResponse({ type: MemoryItemResponseDto })
  @ApiBadRequestResponse({ description: 'Dados inválidos ou tentativa de alterar conteúdo/mídia de cápsula trancada' })
  @ApiForbiddenResponse({ description: 'Recurso pertence a outro casal' })
  @ApiNotFoundResponse({ description: 'Memória ou cápsula não encontrada' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMemoryDto,
  ): Promise<MemoryItemResponseDto | LockedCapsuleResponse> {
    return this.memoriesService.update(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Exclui uma memória ou cápsula do tempo do casal e remove suas mídias do MinIO',
  })
  @ApiNoContentResponse({ description: 'Memória ou cápsula excluída com sucesso' })
  @ApiForbiddenResponse({ description: 'Recurso pertence a outro casal' })
  @ApiNotFoundResponse({ description: 'Memória ou cápsula não encontrada' })
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.memoriesService.remove(user, id);
  }
}
