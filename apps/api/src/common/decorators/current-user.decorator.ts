import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AuthenticatedRequest, AuthenticatedUser } from '../types/authenticated-user.type.js';

/**
 * Extrai o usuário autenticado injetado pelo `JwtAuthGuard` na requisição.
 * Permite obter o objeto inteiro (`@CurrentUser()`) ou um campo (`@CurrentUser('id')`).
 */
export const CurrentUser = createParamDecorator(
  <K extends keyof AuthenticatedUser>(field: K | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    if (!user) return undefined;
    return field ? user[field] : user;
  },
);
