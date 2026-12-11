import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import helmet from 'helmet';
import { resolveHttpsOptions } from '@claw/shared-utilities';
import { RabbitMQLoggerService, RabbitMQService } from '@claw/shared-rabbitmq';
import { AppModule } from './app/app.module';
import { AppConfig } from './app/config/app.config';
import { configureBodyParser } from './app/utilities/body-parser.utility';

// BigInt serialization support (Prisma returns BigInt for large number fields)
(BigInt.prototype as unknown as { toJSON: () => number }).toJSON = function (): number {
  return Number(this);
};

async function bootstrap(): Promise<void> {
  const rabbitLogger = new RabbitMQLoggerService();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    httpsOptions: resolveHttpsOptions(),
  });
  // 100 kB by default; the routes that need more are in `body-limit.constants.ts` (TD-032).
  configureBodyParser(app);
  app.useLogger(app.get(Logger));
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
    rabbitLogger.setRabbitMQ(rabbitMQ, 'ollama-service');
    app.useLogger(rabbitLogger);
  } catch {
    // RabbitMQ not available â€” continue with pino only
  }

  await app.listen(AppConfig.get().OLLAMA_PORT);
}

void bootstrap();
