import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import type { EnvironmentVariables } from './config/env.validation.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService<EnvironmentVariables, true>);
  const logger = new Logger('Bootstrap');

  const port = config.get('PORT', { infer: true });
  const prefix = config.get('API_PREFIX', { infer: true });
  const corsOrigins = config.get('CORS_ORIGINS', { infer: true });

  app.setGlobalPrefix(prefix);
  app.enableCors({ origin: corsOrigins, credentials: true });
  app.enableShutdownHooks();

  await app.listen(port);
  logger.log(`API disponível em http://localhost:${port}/${prefix}`);
  logger.log(`CORS liberado para: ${corsOrigins.join(', ')}`);
}

await bootstrap();
