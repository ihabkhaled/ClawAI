import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import helmet from 'helmet';
import { RabbitMQLoggerService, RabbitMQService } from '@claw/shared-rabbitmq';
import { resolveHttpsOptions } from '@claw/shared-utilities';
import { AppModule } from './app/app.module';
import { AppConfig } from './app/config/app.config';
import { applyBodyParsing } from './common/utilities/body-parsing.utility';
import { requestBodyBudget } from './common/utilities/whole-file-memory-budget.utility';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    // Kept-alive connections of other services would hold a shutdown until Docker kills the process.
    forceCloseConnections: true,
    httpsOptions: resolveHttpsOptions(),
  });
  app.useLogger(app.get(Logger));
  app.use(helmet());
  // Admission before the parser, then JSON up to 75 MB; the raw stream scan route is left alone (ADR-262).
  applyBodyParsing(app, requestBodyBudget);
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

  // A deploy sends SIGTERM: everyone waiting for a conversion gets an answer. The exit is ours: node is PID 1 in the
  // image, where Nest's re-sent signal does nothing.
  app.enableShutdownHooks(['SIGTERM', 'SIGINT'], { useProcessExit: true });
  await app.listen(process.env['PORT'] ?? AppConfig.get().FILES_PORT);
}

void bootstrap();
