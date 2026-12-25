import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { buildThrottlerOptions, SessionRevocationGuard } from '@claw/shared-auth';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { RabbitMQModule } from '@claw/shared-rabbitmq';
import type { IncomingMessage } from 'node:http';

import { isRoutineRoute } from '../common/utilities/routine-route.utility';
import { PrismaModule } from '../infrastructure/database/prisma/prisma.module';
import { RedisModule } from '../infrastructure/redis/redis.module';

import { AuthGuard } from './guards/auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { GlobalExceptionFilter } from './filters/global-exception.filter';
import { LoggingInterceptor } from './interceptors/logging.interceptor';

import { AbuseDefenseModule } from '../modules/abuse-defense/abuse-defense.module';
import { AuthModule } from '../modules/auth/auth.module';
import { RolesModule } from '../modules/roles/roles.module';
import { PlansModule } from '../modules/plans/plans.module';
import { QuotaModule } from '../modules/quota/quota.module';
import { EntitlementsModule } from '../modules/entitlements/entitlements.module';
import { UsersModule } from '../modules/users/users.module';
import { MetricsModule } from '../modules/metrics/metrics.module';
import { SessionsModule } from '../modules/sessions/sessions.module';
import { HealthModule } from '../modules/health/health.module';
import { DeploymentModule } from '../modules/deployment/deployment.module';
import { SystemSettingsModule } from '../modules/system-settings/system-settings.module';
import { OpsTokensModule } from '../modules/ops-tokens/ops-tokens.module';
import { CreditModule } from '../modules/credit/credit.module';
import { NotificationsModule } from '../modules/notifications/notifications.module';
import { AdminStatisticsModule } from '../modules/admin-statistics/admin-statistics.module';
import { GrafanaAccessModule } from '../modules/grafana-access/grafana-access.module';
import { UsageAttributionModule } from '../modules/usage-attribution/usage-attribution.module';
import { TunableSettingsModule } from '../modules/tunable-settings/tunable-settings.module';
import { DeepResearchAllowanceModule } from '../modules/deep-research-allowance/deep-research-allowance.module';
import { PriceChangeNoticeModule } from '../modules/price-change-notice/price-change-notice.module';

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
          if (isRoutineRoute(req.url) && res.statusCode < 400 && error === undefined) {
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
            // The refresh cookie travels in both directions (ADR-279).
            'req.headers.cookie',
            'res.headers["set-cookie"]',
            'req.body.password',
            'req.body.refreshToken',
            'req.body.apiKey',
            'req.body.token',
            'req.body.secret',
          ],
          censor: '[REDACTED]',
        },
        customProps: (req: IncomingMessage) => ({
          serviceName: 'auth-service',
          requestId: req.headers['x-request-id'] ?? undefined,
          traceId: req.headers['x-trace-id'] ?? undefined,
        }),
      },
    }),
    RabbitMQModule.forRootAsync({
      useFactory: () => ({
        url: process.env['RABBITMQ_URL'] ?? 'amqp://localhost:5672',
        serviceName: 'auth-service',
      }),
    }),
    PrismaModule,
    RedisModule,
    // auth-service had no scheduler before PAYG credit. Both credit jobs take a
    // Redis lock, so registering one here cannot double-run work if this
    // service is ever scaled past a single replica.
    ScheduleModule.forRoot(),
    // The global exception filter reports authenticated 429s and 403s to it (ADR-233).
    AbuseDefenseModule,
    AuthModule,
    RolesModule,
    PlansModule,
    QuotaModule,
    EntitlementsModule,
    UsersModule,
    MetricsModule,
    SessionsModule,
    HealthModule,
    DeploymentModule,
    SystemSettingsModule,
    OpsTokensModule,
    CreditModule,
    NotificationsModule,
    AdminStatisticsModule,
    GrafanaAccessModule,
    UsageAttributionModule,
    TunableSettingsModule,
    DeepResearchAllowanceModule,
    PriceChangeNoticeModule,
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
