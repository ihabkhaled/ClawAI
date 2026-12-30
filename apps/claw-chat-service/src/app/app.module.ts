import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import {
  buildThrottlerOptions,
  createRedisThrottlerStorage,
  SessionRevocationGuard,
} from '@claw/shared-auth';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { RabbitMQModule } from '@claw/shared-rabbitmq';
import { EntitlementsModule, PermissionGuard } from '@claw/shared-entitlements';
import { CachedSettingsReader } from '@claw/shared-settings';
import type { IncomingMessage } from 'node:http';

import { PrismaModule } from '../infrastructure/database/prisma/prisma.module';
import { PrismaService } from '../infrastructure/database/prisma/prisma.service';
import { createPaygFinalizeStore } from '../infrastructure/payg/payg-finalize.store';
import { RedisModule } from '../infrastructure/redis/redis.module';
import { RedisService } from '../infrastructure/redis/redis.service';
import { ENTITLEMENTS_TIMEOUT_MS } from '../common/constants';

import { AppConfig } from './config/app.config';

import { AuthGuard } from './guards/auth.guard';
import { AppLanguageInterceptor } from './interceptors/app-language.interceptor';
import { ClientSurfaceInterceptor } from './interceptors/client-surface.interceptor';
import { EffortInterceptor } from './interceptors/effort.interceptor';
import { RetiredModelInterceptor } from './interceptors/retired-model.interceptor';
import { RolesGuard } from './guards/roles.guard';
import { GlobalExceptionFilter } from './filters/global-exception.filter';
import { LoggingInterceptor } from './interceptors/logging.interceptor';

import { HealthModule } from '../modules/health/health.module';
import { MetricsModule } from '../modules/metrics/metrics.module';
import { ChatThreadsModule } from '../modules/chat-threads/chat-threads.module';
import { CodingAgentChatsModule } from '../modules/coding-agent-chats/coding-agent-chats.module';
import { ChatSharesModule } from '../modules/chat-shares/chat-shares.module';
import { PromptLibraryModule } from '../modules/prompt-library/prompt-library.module';
import { ChatMessagesModule } from '../modules/chat-messages/chat-messages.module';
import { ContextReceiptsModule } from '../modules/context-receipts/context-receipts.module';
import { ContextPreviewModule } from '../modules/context-preview/context-preview.module';
import { AccountDeletionModule } from '../modules/account-deletion/account-deletion.module';
import { chatSettingsRegistry } from '../modules/tunable-settings/settings/chat.settings';
import { TunableSettingsModule } from '../modules/tunable-settings/tunable-settings.module';

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        transport:
          process.env['NODE_ENV'] !== 'production'
            ? { target: 'pino-pretty', options: { colorize: true } }
            : undefined,
        level: process.env['NODE_ENV'] !== 'production' ? 'debug' : 'info',
        autoLogging: {
          ignore: (req: IncomingMessage): boolean => (req.url ?? '').includes('/stream/'),
        },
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
          serviceName: 'chat-service',
          requestId: req.headers['x-request-id'] ?? undefined,
          traceId: req.headers['x-trace-id'] ?? undefined,
        }),
      },
    }),
    RabbitMQModule.forRootAsync({
      useFactory: () => ({
        url: process.env['RABBITMQ_URL'] ?? 'amqp://localhost:5672',
        serviceName: 'chat-service',
      }),
    }),
    // Global. Provides the PaygMeter every money-spending path reserves
    // against, by CLASS token, so a manager injects `private readonly payg:
    // PaygMeter` and a missing provider is a boot error rather than a silent
    // `undefined` that skips metering everywhere.
    EntitlementsModule.forRootAsync({
      imports: [TunableSettingsModule],
      inject: [CachedSettingsReader, PrismaService],
      // The settle-retry numbers are registry settings (rule 76): read on every use, so an edit applies at once.
      useFactory: (reader: CachedSettingsReader, prisma: PrismaService) => ({
        authServiceUrl: AppConfig.get().AUTH_SERVICE_URL,
        interServiceToken: AppConfig.get().INTER_SERVICE_AUTH_TOKEN,
        timeoutMs: ENTITLEMENTS_TIMEOUT_MS,
        finalizeRetryBaseDelayMs: () =>
          reader.get(chatSettingsRegistry.settings.paygFinalizeRetryBaseDelayMs),
        finalizeRetryMaxDelayMs: () =>
          reader.get(chatSettingsRegistry.settings.paygFinalizeRetryMaxDelayMs),
        finalizeRetryMaxPending: () =>
          reader.get(chatSettingsRegistry.settings.paygFinalizeRetryMaxPending),
        finalizeReplayIntervalMs: () =>
          reader.get(chatSettingsRegistry.settings.paygFinalizeReplayIntervalMs),
        finalizeReplayBatchSize: () =>
          reader.get(chatSettingsRegistry.settings.paygFinalizeReplayBatchSize),
        // Settles auth-service has not confirmed survive a restart (shared-entitlements PaygFinalizeStore).
        finalizeStore: createPaygFinalizeStore(prisma),
      }),
    }),
    PrismaModule,
    RedisModule,
    HealthModule,
    MetricsModule,
    ChatThreadsModule,
    CodingAgentChatsModule,
    ChatSharesModule,
    PromptLibraryModule,
    ChatMessagesModule,
    ContextReceiptsModule,
    ContextPreviewModule,
    AccountDeletionModule,
    TunableSettingsModule,
    // Redis-backed so the budget is shared across every chat-service replica (4 in production)
    // instead of each replica keeping its own in-memory counter
    // (docs/11-runbooks/dos-resilience-controls.md §1, ADR-077).
    ThrottlerModule.forRootAsync({
      imports: [RedisModule],
      inject: [RedisService],
      useFactory: (redis: RedisService) => ({
        ...buildThrottlerOptions({
          ttl: Number(process.env['THROTTLE_TTL'] ?? 60000),
          limit: Number(process.env['THROTTLE_LIMIT'] ?? 2500),
        }),
        storage: createRedisThrottlerStorage(redis.getClient()),
      }),
    }),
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
      // Enforces @RequirePermissions (the admin settings routes); a route without it passes untouched.
      provide: APP_GUARD,
      useExisting: PermissionGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: LoggingInterceptor,
    },
    {
      // Attributes every request's model calls to the app in its token (analytics only).
      provide: APP_INTERCEPTOR,
      useClass: ClientSurfaceInterceptor,
    },
    {
      // The work log of every chat surface is written in the language the app is shown in.
      provide: APP_INTERCEPTOR,
      useClass: AppLanguageInterceptor,
    },
    {
      // A retired model named in any request body becomes its successor.
      provide: APP_INTERCEPTOR,
      useClass: RetiredModelInterceptor,
    },
    {
      // The model effort the user picked, for every surface.
      provide: APP_INTERCEPTOR,
      useClass: EffortInterceptor,
    },
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
