import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';

/**
 * Filtro global de exceções para evitar vazamento de stack traces, queries SQL
 * ou metadados internos do Prisma/banco em respostas HTTP 500.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const rawBody = exception.getResponse();
      const payload =
        typeof rawBody === 'string'
          ? {
              statusCode: status,
              message: rawBody,
            }
          : rawBody;

      response.status(status).json(payload);
      return;
    }

    const internalMessage = exception instanceof Error ? `${exception.name}: ${exception.message}` : String(exception);
    this.logger.error(
      `Falha interna não tratada em ${request.method} ${request.originalUrl ?? request.url} -> ${internalMessage}`,
      exception instanceof Error ? exception.stack : undefined,
    );

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'Internal Server Error',
      message: 'Erro interno do servidor',
    });
  }
}
