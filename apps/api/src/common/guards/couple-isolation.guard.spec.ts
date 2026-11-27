import { type ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { AuthenticatedUser } from '../types/authenticated-user.type.js';
import { assertCoupleOwnership, CoupleIsolationGuard } from './couple-isolation.guard.js';

function createHttpContext(req: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
}

const baseUser: AuthenticatedUser = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Daniel',
  email: 'daniel@example.com',
  avatarUrl: null,
  coupleId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
};

describe('CoupleIsolationGuard & assertCoupleOwnership', () => {
  const guard = new CoupleIsolationGuard();

  it('rejeita requisição sem usuário autenticado com 401', () => {
    expect(() => guard.canActivate(createHttpContext({}))).toThrow(UnauthorizedException);
  });

  it('rejeita usuário sem coupleId com 403', () => {
    const ctx = createHttpContext({ user: { ...baseUser, coupleId: null } });
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('bloqueia acesso quando params/query/body contêm outro coupleId', () => {
    const otherCoupleId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    expect(() => guard.canActivate(createHttpContext({ user: baseUser, params: { coupleId: otherCoupleId } }))).toThrow(
      ForbiddenException,
    );
    expect(() => guard.canActivate(createHttpContext({ user: baseUser, query: { coupleId: otherCoupleId } }))).toThrow(
      ForbiddenException,
    );
    expect(() => guard.canActivate(createHttpContext({ user: baseUser, body: { coupleId: otherCoupleId } }))).toThrow(
      ForbiddenException,
    );
  });

  it('permite acesso quando o usuário pertence ao mesmo coupleId', () => {
    const ctx = createHttpContext({
      user: baseUser,
      params: { coupleId: baseUser.coupleId },
    });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('assertCoupleOwnership valida entidades pertencentes ao casal', () => {
    expect(() => assertCoupleOwnership(null, baseUser.coupleId!)).toThrow(ForbiddenException);
    expect(() => assertCoupleOwnership(baseUser.coupleId, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')).toThrow(
      ForbiddenException,
    );
    expect(() => assertCoupleOwnership(baseUser.coupleId, baseUser.coupleId!)).not.toThrow();
  });
});
