import {
  applyDecorators,
  CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiForbiddenResponse } from '@nestjs/swagger';
import type { AuthenticatedRequest } from '../types/authenticated-user.type.js';

function readStringRecordValue(source: unknown, key: string): string | undefined {
  if (!source || typeof source !== 'object') return undefined;
  const candidate = (source as Record<string, unknown>)[key];
  return typeof candidate === 'string' && candidate.trim() !== '' ? candidate.trim() : undefined;
}

/**
 * Verificação padrão de isolamento multi-tenant por `coupleId`.
 * Use nos services ao carregar entidades (ex.: Memory, Media, Couple) do banco
 * para garantir que o recurso pertence ao `coupleId` do usuário autenticado.
 */
export function assertCoupleOwnership(
  userCoupleId: string | null | undefined,
  resourceCoupleId: string,
): asserts userCoupleId is string {
  if (!userCoupleId) {
    throw new ForbiddenException('Usuário ainda não está vinculado a um casal');
  }
  if (userCoupleId !== resourceCoupleId) {
    throw new ForbiddenException('Acesso negado: este recurso pertence a outro casal');
  }
}

/**
 * Guard de isolamento multi-tenant:
 * 1. Garante que o usuário autenticado possui um `coupleId` vinculado.
 * 2. Caso a requisição informe explicitamente `coupleId` (params, query ou body),
 *    bloqueia imediatamente se for diferente do `coupleId` do usuário.
 */
@Injectable()
export class CoupleIsolationGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;

    if (!user) {
      throw new UnauthorizedException('Usuário não autenticado');
    }

    if (!user.coupleId) {
      throw new ForbiddenException('Usuário ainda não está vinculado a um casal');
    }

    const requestedCoupleId =
      readStringRecordValue(request.params, 'coupleId') ??
      readStringRecordValue(request.query, 'coupleId') ??
      readStringRecordValue(request.body, 'coupleId');

    if (requestedCoupleId && requestedCoupleId !== user.coupleId) {
      throw new ForbiddenException('Acesso negado: este recurso pertence a outro casal');
    }

    return true;
  }
}

/** Decorator composto para rotas restritas a membros de um casal com isolamento de `coupleId`. */
export const RequireCouple = () =>
  applyDecorators(
    UseGuards(CoupleIsolationGuard),
    ApiForbiddenResponse({ description: 'Usuário sem casal vinculado ou tentando acessar dados de outro casal' }),
  );
