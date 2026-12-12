import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { RabbitMQModule } from '@claw/shared-rabbitmq';
import {
  AuthGuard,
  buildThrottlerOptions,
  RolesGuard,
  SessionRevocationGuard,
} from '@claw/shared-auth';
import { EntitlementsModule, PermissionGuard } from '@claw/shared-entitlements';
import { PAYMENT_SERVICE } from '@claw/shared-constants';
import type { IncomingMessage } from 'node:http';

import { AppConfig } from './config/app.config';
import { PAYMENT_LOG_REDACTION_PATHS } from './config/payment-log-redaction.constants';
import { PrismaModule } from '../infrastructure/database/prisma/prisma.module';
import { RedisModule } from '../infrastructure/redis/redis.module';
import { GlobalExceptionFilter } from './filters/global-exception.filter';
import { LoggingInterceptor } from './interceptors/logging.interceptor';
import { BillingModule } from '../modules/billing/billing.module';
import { CheckoutModule } from '../modules/checkout/checkout.module';
import { PlanCatalogModule } from '../modules/plan-catalog/plan-catalog.module';
import { SubscriptionsModule } from '../modules/subscriptions/subscriptions.module';
import { WebhooksModule } from '../modules/webhooks/webhooks.module';
import { DisplayFxModule } from '../modules/display-fx/display-fx.module';
import { FxModule } from '../modules/fx/fx.module';
import { OutboxModule } from '../modules/outbox/outbox.module';
import { GatewaysModule } from '../modules/gateways/gateways.module';
import { HealthModule } from '../modules/health/health.module';
import { ReconciliationModule } from '../modules/reconciliation/reconciliation.module';
import { InternalPaymentsModule } from '../modules/internal-payments/internal-payments.module';
import { RefundsModule } from '../modules/refunds/refunds.module';
import { BillingDashboardModule } from '../modules/billing-dashboard/billing-dashboard.module';
import { AdminUserBillingModule } from '../modules/admin-user-billing/admin-user-billing.module';
import { GatewayConfigModule } from '../modules/gateway-config/gateway-config.module';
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
        // Redaction list is deliberately broad. A payment service handles more
        // secret-shaped fields than any other, and a leaked gateway token or
        // signature header in a log is a full compromise of that credential.
        redact: {
          paths: PAYMENT_LOG_REDACTION_PATHS,
          censor: '[REDACTED]',
        },
        customProps: (req: IncomingMessage) => ({
          serviceName: PAYMENT_SERVICE,
          requestId: req.headers['x-request-id'] ?? undefined,
          traceId: req.headers['x-trace-id'] ?? undefined,
        }),
      },
    }),
    RabbitMQModule.forRootAsync({
      useFactory: () => ({
        url: process.env['RABBITMQ_URL'] ?? 'amqp://localhost:5672',
        serviceName: PAYMENT_SERVICE,
      }),
    }),
    ThrottlerModule.forRoot(
      buildThrottlerOptions({
        ttl: Number(process.env['THROTTLE_TTL'] ?? 60_000),
        limit: Number(process.env['THROTTLE_LIMIT'] ?? 2500),
      }),
    ),
    ScheduleModule.forRoot(),
    EntitlementsModule.forRoot({
      authServiceUrl: AppConfig.get().AUTH_SERVICE_URL,
      interServiceToken: AppConfig.get().INTER_SERVICE_AUTH_TOKEN,
    }),
    PrismaModule,
    RedisModule,
    HealthModule,
    GatewaysModule,
    FxModule,
    DisplayFxModule,
    OutboxModule,
    BillingModule,
    PlanCatalogModule,
    CheckoutModule,
    SubscriptionsModule,
    WebhooksModule,
    ReconciliationModule,
    InternalPaymentsModule,
    RefundsModule,
    BillingDashboardModule,
    AdminUserBillingModule,
    GatewayConfigModule,
    AccountDeletionModule,
    TunableSettingsModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: SessionRevocationGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useExisting: PermissionGuard },
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
