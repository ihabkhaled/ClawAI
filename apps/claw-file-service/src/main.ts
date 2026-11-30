import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import helmet from 'helmet';
import { RabbitMQLoggerService, RabbitMQService } from '@claw/shared-rabbitmq';
import { resolveHttpsOptions } from '@claw/shared-utilities';
import { AppModule } from './app/app.module';
import { AppConfig } from './app/config/app.config';
import { createRequestBodyAdmission } from './common/utilities/request-body-admission.utility';
import { requestBodyBudget } from './common/utilities/whole-file-memory-budget.utility';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    httpsOptions: resolveHttpsOptions(),
  });
  app.useLogger(app.get(Logger));
  app.use(helmet());
  // Before the body parser: a large body is read only when there is memory for it.
  app.use(createRequestBodyAdmission(requestBodyBudget));
  // Allow large file uploads (base64-encoded in JSON body, up to 75MB)
  app.useBodyParser('json', { limit: '75mb' });
  app.setGlobalPrefix('api/v1');
  const clawHost = process.env['CLAW_HOSTNAME'] ?? 'claw.local';
  const corsOrigins = process.env['CORS_ORIGINS']?.split(',') ?? [
    `https://${clawHost}`,
    `https://${clawHost}:3000`,
  ];
  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID'],
  });
  try {
    const rabbitMQ = app.get(RabbitMQService);
    const rabbitLogger = new RabbitMQLoggerService();
    rabbitLogger.setRabbitMQ(rabbitMQ, 'file-service');
    app.useLogger(rabbitLogger);
  } catch {
    // RabbitMQ not available â€” continue with pino only
  }

  await app.listen(process.env['PORT'] ?? AppConfig.get().FILES_PORT);
}

void bootstrap();
