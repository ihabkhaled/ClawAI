import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { buildThrottlerOptions, SessionRevocationGuard } from '@claw/shared-auth';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { RabbitMQModule } from '@claw/shared-rabbitmq';
import { EntitlementsModule, PermissionGuard } from '@claw/shared-entitlements';
import type { IncomingMessage } from 'node:http';

import { AppConfig } from './config/app.config';
import { PrismaModule } from '../infrastructure/database/prisma/prisma.module';
import { RedisModule } from '../infrastructure/redis/redis.module';

import { AuthGuard } from './guards/auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { GlobalExceptionFilter } from './filters/global-exception.filter';
import { LoggingInterceptor } from './interceptors/logging.interceptor';

import { HealthModule } from '../modules/health/health.module';
import { RoutingModule } from '../modules/routing/routing.module';
import { ClassifierModule } from '../modules/classifier/classifier.module';
import { LearningLoopModule } from '../modules/learning-loop/learning-loop.module';
import { ObservabilityModule } from '../modules/observability/observability.module';
import { PlaygroundModule } from '../modules/playground/playground.module';
import { ReliabilityModule } from '../modules/reliability/reliability.module';
import { RouteEvaluatorModule } from '../modules/route-evaluator/route-evaluator.module';
import { RouterModelsModule } from '../modules/router-models/router-models.module';
import { RouterConfigurationAdminModule } from '../modules/router-configuration-admin/router-configuration-admin.module';
import { AssistantModelsModule } from '../modules/assistant-models/assistant-models.module';
import { ScoringModule } from '../modules/scoring/scoring.module';
import { SyncModule } from '../modules/sync/sync.module';
import { TaxonomyModule } from '../modules/taxonomy/taxonomy.module';
import { WorkflowsModule } from '../modules/workflows/workflows.module';
import { AccountDeletionModule } from '../modules/account-deletion/account-deletion.module';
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
          serviceName: 'routing-service',
          requestId: req.headers['x-request-id'] ?? undefined,
          traceId: req.headers['x-trace-id'] ?? undefined,
        }),
      },
    }),
    RabbitMQModule.forRootAsync({
      useFactory: () => ({
        url: process.env['RABBITMQ_URL'] ?? 'amqp://localhost:5672',
        serviceName: 'routing-service',
      }),
    }),
    EntitlementsModule.forRoot({
      authServiceUrl: AppConfig.get().AUTH_SERVICE_URL,
      interServiceToken: AppConfig.get().INTER_SERVICE_AUTH_TOKEN,
    }),
    PrismaModule,
    RedisModule,
    HealthModule,
    RoutingModule,
    RouterModelsModule,
    RouterConfigurationAdminModule,
    AssistantModelsModule,
    TaxonomyModule,
    ClassifierModule,
    ScoringModule,
    ReliabilityModule,
    RouteEvaluatorModule,
    WorkflowsModule,
    LearningLoopModule,
    ObservabilityModule,
    PlaygroundModule,
    SyncModule,
    AccountDeletionModule,
    TunableSettingsModule,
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
