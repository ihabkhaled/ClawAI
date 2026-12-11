import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import helmet from 'helmet';
import { RabbitMQLoggerService, RabbitMQService } from '@claw/shared-rabbitmq';
import { resolveHttpsOptions } from '@claw/shared-utilities';
import { AppModule } from './app/app.module';
import { AppConfig } from './app/config/app.config';
import { configureBodyParser } from './app/utilities/body-parser.utility';
import { resolveCorsOrigins } from './common/utilities/cors-origins.utility';
import { WEB_SESSION_HEADER } from './modules/auth/constants/web-session.constants';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    httpsOptions: resolveHttpsOptions(),
  });
  // 100 kB by default; the routes that need more are in `body-limit.constants.ts` (TD-032).
  configureBodyParser(app);
  app.useLogger(app.get(Logger));
  app.use(helmet());
  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin: resolveCorsOrigins(),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID', WEB_SESSION_HEADER],
  });
  try {
    const rabbitMQ = app.get(RabbitMQService);
    const rabbitLogger = new RabbitMQLoggerService();
    rabbitLogger.setRabbitMQ(rabbitMQ, 'auth-service');
    app.useLogger(rabbitLogger);
  } catch {
    // RabbitMQ not available â€” continue with pino only
  }

  await app.listen(process.env['PORT'] ?? AppConfig.get().AUTH_PORT);
}

void bootstrap();
