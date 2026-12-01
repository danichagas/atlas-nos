import { Logger, RequestMethod, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Response } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import type { EnvironmentVariables } from './config/env.validation.js';
import { HealthController } from './health/health.controller.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });
  const config = app.get(ConfigService<EnvironmentVariables, true>);
  const logger = new Logger('Bootstrap');

  const nodeEnv = config.get('NODE_ENV', { infer: true });
  const port = config.get('PORT', { infer: true });
  const prefix = config.get('API_PREFIX', { infer: true }).replace(/^\/+|\/+$/g, '');
  const corsOrigins = config.get('CORS_ORIGINS', { infer: true });

  // Confia no primeiro reverse proxy (Render, Railway, Fly.io, Nginx) para IP real no rate limiting
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.useBodyParser('json', { limit: '100kb' });
  app.useBodyParser('urlencoded', { limit: '100kb', extended: true });

  // Mantém GET /health público na raiz para Render/Railway e preserva GET /<prefix>/health
  app.setGlobalPrefix(prefix, {
    exclude: [{ path: 'health', method: RequestMethod.GET }],
  });
  if (prefix) {
    const healthController = app.get(HealthController);
    app.getHttpAdapter().get(`/${prefix}/health`, (_req, res) => {
      (res as unknown as Response).status(200).json(healthController.check());
    });
  }

  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.enableCors({ origin: corsOrigins, credentials: true });
  app.enableShutdownHooks();

  if (nodeEnv !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Atlas NOS API')
      .setDescription(
        'API de autenticação, pareamento privado de casais, memórias georreferenciadas e cápsulas do tempo.',
      )
      .setVersion('0.1.0')
      .addBearerAuth()
      .build();
    const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, swaggerDocument);
  }

  await app.listen(port, '0.0.0.0');
  logger.log(`API escutando em http://0.0.0.0:${port}/${prefix} (healthcheck: /health)`);
  if (nodeEnv !== 'production') {
    logger.log(`Swagger disponível em http://localhost:${port}/docs`);
  }
  logger.log(`CORS liberado para: ${corsOrigins.join(', ')}`);
}

await bootstrap();
