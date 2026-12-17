import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import helmet from 'helmet';
import { resolveHttpsOptions } from '@claw/shared-utilities';
import { RabbitMQLoggerService, RabbitMQService } from '@claw/shared-rabbitmq';
import { AppModule } from './app.module';
import { AppConfig } from './config/app.config';
import { configureBodyParser } from './utilities/body-parser.utility';

/** Starts the HTTPS API (roles `api` and `all`). */
export async function bootstrapResearchApi(): Promise<void> {
  const config = AppConfig.get();

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    httpsOptions: resolveHttpsOptions(),
  });
  // 100 kB by default; the routes that need more are in `body-limit.constants.ts` (TD-032).
  configureBodyParser(app);
  app.useLogger(app.get(Logger));
  // A deploy sends SIGTERM: modules close their timers, consumers and database connections instead
  // of being killed with work in flight.
  app.enableShutdownHooks(['SIGTERM', 'SIGINT']);
  app.use(helmet());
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
    rabbitLogger.setRabbitMQ(rabbitMQ, 'research-service');
    app.useLogger(rabbitLogger);
  } catch {
    // RabbitMQ not available: continue with pino only
  }

  await app.listen(process.env['PORT'] ?? config.RESEARCH_PORT);
}
