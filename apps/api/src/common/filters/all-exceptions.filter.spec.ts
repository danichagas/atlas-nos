import { type ArgumentsHost, ForbiddenException } from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter.js';

function createHttpHostMock() {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ method: 'POST', originalUrl: '/api/memories' }),
    }),
  } as unknown as ArgumentsHost;

  return { host, status, json };
}

describe('AllExceptionsFilter', () => {
  it('preserva status e payload estruturado para HttpException', () => {
    const filter = new AllExceptionsFilter();
    const { host, status, json } = createHttpHostMock();

    filter.catch(
      new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        message: 'Faltam 120 metros para chegar ao local',
        remainingMeters: 120,
      }),
      host,
    );

    expect(status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith({
      statusCode: 403,
      error: 'Forbidden',
      message: 'Faltam 120 metros para chegar ao local',
      remainingMeters: 120,
    });
  });

  it('oculta stack trace, SQL e metadados internos em exceções 500 inesperadas', () => {
    const filter = new AllExceptionsFilter();
    const { host, status, json } = createHttpHostMock();

    const prismaLikeError = new Error(
      'Invalid `prisma.$queryRaw()` invocation: SELECT "passwordHash" FROM "User" WHERE id = $1',
    );
    prismaLikeError.name = 'PrismaClientKnownRequestError';

    filter.catch(prismaLikeError, host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'Erro interno do servidor',
    });
    const serialized = JSON.stringify(json.mock.calls[0]?.[0]);
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain('PrismaClient');
  });
});
