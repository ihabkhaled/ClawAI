import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { buildThrottlerOptions, SessionRevocationGuard } from '@claw/shared-auth';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { RabbitMQModule } from '@claw/shared-rabbitmq';
import { EntitlementsModule, PermissionGuard } from '@claw/shared-entitlements';
import { CachedSettingsReader } from '@claw/shared-settings';
import type { IncomingMessage } from 'node:http';

import { AppConfig } from './config/app.config';
import { PrismaModule } from '../infrastructure/database/prisma/prisma.module';
import { PrismaService } from '../infrastructure/database/prisma/prisma.service';
import { createPaygFinalizeStore } from '../infrastructure/payg/payg-finalize.store';
import { RedisModule } from '../infrastructure/redis/redis.module';
import { ClamavModule } from '../infrastructure/clamav/clamav.module';

import { AuthGuard } from './guards/auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { GlobalExceptionFilter } from './filters/global-exception.filter';
import { LoggingInterceptor } from './interceptors/logging.interceptor';

import { FileManageModule } from '../modules/file-manage/file-manage.module';
import { ComposeModule } from '../modules/compose/compose.module';
import { FileTransformModule } from '../modules/file-transform/file-transform.module';
import { FilesModule } from '../modules/files/files.module';
import { HealthModule } from '../modules/health/health.module';
import { MetricsModule } from '../modules/metrics/metrics.module';
import { ArtifactsModule } from '../modules/artifacts/artifacts.module';
import { AccountDeletionModule } from '../modules/account-deletion/account-deletion.module';
import { fileSettingsRegistry } from '../modules/tunable-settings/settings/file.settings';
import { FileTunableSettingsModule } from '../modules/tunable-settings/tunable-settings.module';

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        transport:
          process.env['NODE_ENV'] !== 'production'
            ? { target: 'pino-pretty', options: { colorize: true } }
            : undefined,
        level: process.env['NODE_ENV'] !== 'production' ? 'debug' : 'info',
        customLogLevel: (req, res, error) => {
          const isRoutineHealth = (req.url ?? '').split('?')[0] === '/api/v1/health';
          if (isRoutineHealth && res.statusCode < 400 && error === undefined) {
            return 'silent';
          }
          if (res.statusCode >= 500 || error !== undefined) {
            return 'error';
          }
          return res.statusCode >= 400 ? 'warn' : 'info';
        },
        redact: {
          paths: [
            'req.headers.authorization',
            'req.body.password',
            'req.body.refreshToken',
            'req.body.apiKey',
            'req.body.token',
            'req.body.secret',
          ],
          censor: '[REDACTED]',
        },
        customProps: (req: IncomingMessage) => ({
          serviceName: 'file-service',
          requestId: req.headers['x-request-id'] ?? undefined,
          traceId: req.headers['x-trace-id'] ?? undefined,
        }),
      },
    }),
    RabbitMQModule.forRootAsync({
      useFactory: () => ({
        url: process.env['RABBITMQ_URL'] ?? 'amqp://localhost:5672',
        serviceName: 'file-service',
      }),
    }),
    PrismaModule,
    RedisModule,
    ClamavModule,
    ScheduleModule.forRoot(),
    FilesModule,
    FileManageModule,
    FileTransformModule,
    ComposeModule,
    HealthModule,
    MetricsModule,
    FileTunableSettingsModule,
    ArtifactsModule,
    AccountDeletionModule,
    EntitlementsModule.forRootAsync({
      imports: [FileTunableSettingsModule],
      inject: [CachedSettingsReader, PrismaService],
      // The settle-retry numbers are registry settings (rule 76): read on every use, so an edit applies at once.
      useFactory: (reader: CachedSettingsReader, prisma: PrismaService) => ({
        authServiceUrl: AppConfig.get().AUTH_SERVICE_URL,
        interServiceToken: AppConfig.get().INTER_SERVICE_AUTH_TOKEN,
        finalizeRetryBaseDelayMs: () =>
          reader.get(fileSettingsRegistry.settings.paygFinalizeRetryBaseDelayMs),
        finalizeRetryMaxDelayMs: () =>
          reader.get(fileSettingsRegistry.settings.paygFinalizeRetryMaxDelayMs),
        finalizeRetryMaxPending: () =>
          reader.get(fileSettingsRegistry.settings.paygFinalizeRetryMaxPending),
        finalizeReplayIntervalMs: () =>
          reader.get(fileSettingsRegistry.settings.paygFinalizeReplayIntervalMs),
        finalizeReplayBatchSize: () =>
          reader.get(fileSettingsRegistry.settings.paygFinalizeReplayBatchSize),
        // Settles auth-service has not confirmed survive a restart (shared-entitlements PaygFinalizeStore).
        finalizeStore: createPaygFinalizeStore(prisma),
      }),
    }),
    ThrottlerModule.forRoot(
      buildThrottlerOptions({
        ttl: Number(process.env['THROTTLE_TTL'] ?? 60000),
        limit: Number(process.env['THROTTLE_LIMIT'] ?? 2500),
      }),
    ),
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: SessionRevocationGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_GUARD,
      useExisting: PermissionGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: LoggingInterceptor,
    },
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
