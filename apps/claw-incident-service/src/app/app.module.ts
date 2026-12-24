import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Module } from '@nestjs/common';
import {
  AuthGuard,
  buildThrottlerOptions,
  RolesGuard,
  SessionRevocationGuard,
} from '@claw/shared-auth';
import { INCIDENT_SERVICE } from '@claw/shared-constants';
import { RabbitMQModule } from '@claw/shared-rabbitmq';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { EntitlementsModule, PermissionGuard } from '@claw/shared-entitlements';

import { AppConfig } from './config/app.config';
import { IncidentErrorFilter } from './filters/incident-error.filter';
import { PrismaModule } from '../infrastructure/database/prisma/prisma.module';
import { RedisModule } from '../infrastructure/redis/redis.module';
import { HealthModule } from '../modules/health/health.module';
import { IncidentAdminModule } from '../modules/incident-admin/incident-admin.module';
import { IncidentFixesModule } from '../modules/incident-fixes/incident-fixes.module';
import { IncidentGroupingModule } from '../modules/incident-grouping/incident-grouping.module';
import { IncidentGuardModule } from '../modules/incident-guard/incident-guard.module';
import { IncidentIngestModule } from '../modules/incident-ingest/incident-ingest.module';
import { IncidentKeysModule } from '../modules/incident-keys/incident-keys.module';
import { IncidentOwnDataModule } from '../modules/incident-own-data/incident-own-data.module';
import { INCIDENT_QUEUE_PREFIX } from '../modules/incidents/constants/incident-queue.constants';
import { IncidentMetricsModule } from '../modules/metrics/incident-metrics.module';
import { TunableSettingsModule } from '../modules/tunable-settings/tunable-settings.module';

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: AppConfig.get().NODE_ENV === 'production' ? 'info' : 'debug',
        redact: {
          paths: [
            'req.headers.authorization',
            'req.headers.cookie',
            'req.headers["x-claw-incident-signature"]',
            'req.headers["x-claw-incident-nonce"]',
            'req.headers["x-claw-incident-key-id"]',
            'req.body',
          ],
          censor: '[REDACTED]',
        },
        customProps: (request) => ({
          serviceName: INCIDENT_SERVICE,
          requestId: request.headers['x-request-id'],
          traceId: request.headers['x-trace-id'],
        }),
      },
    }),
    // A second brake only: it is per process and skips the inter-service token. The limits that count are the
    // fail-closed Redis budgets of IncidentGuardModule.
    ThrottlerModule.forRoot(buildThrottlerOptions({ ttl: 60_000, limit: 2500 })),
    RabbitMQModule.forRootAsync({
      useFactory: () => ({
        url: AppConfig.get().RABBITMQ_URL,
        serviceName: INCIDENT_SERVICE,
        queuePrefix: INCIDENT_QUEUE_PREFIX,
        prefetchCount: 1,
      }),
    }),
    EntitlementsModule.forRoot({
      authServiceUrl: AppConfig.get().AUTH_SERVICE_URL,
      interServiceToken: AppConfig.get().INTER_SERVICE_AUTH_TOKEN,
    }),
    HealthModule,
    PrismaModule,
    RedisModule,
    IncidentMetricsModule,
    // The admin-tunable settings registry (rule 76): the `incident.*` keys.
    TunableSettingsModule,
    IncidentGuardModule,
    IncidentKeysModule,
    IncidentGroupingModule,
    IncidentIngestModule,
    IncidentOwnDataModule,
    IncidentAdminModule,
    IncidentFixesModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: IncidentErrorFilter },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: SessionRevocationGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useExisting: PermissionGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
