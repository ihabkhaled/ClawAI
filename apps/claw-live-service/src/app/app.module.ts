import { APP_GUARD } from '@nestjs/core';
import { Module } from '@nestjs/common';
import {
  AuthGuard,
  buildThrottlerOptions,
  RolesGuard,
  SessionRevocationGuard,
} from '@claw/shared-auth';
import { LIVE_SERVICE } from '@claw/shared-constants';
import { EntitlementsModule } from '@claw/shared-entitlements';
import { RabbitMQModule } from '@claw/shared-rabbitmq';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';

import { AppConfig } from './config/app.config';
import { AdminModule } from '../modules/admin/admin.module';
import { BillingModule } from '../modules/billing/billing.module';
import { DeletionModule } from '../modules/deletion/deletion.module';
import { EnhanceModule } from '../modules/enhance/enhance.module';
import { HealthModule } from '../modules/health/health.module';
import { HighlightGatewayModule } from '../modules/highlights/gateway/highlight-gateway.module';
import { highlightMediaSafeRequestLog } from '../modules/highlights/delivery/utilities/highlight-media-log.utility';
import { HighlightsModule } from '../modules/highlights/highlights.module';
import { HistoryModule } from '../modules/history/history.module';
import { MediaLinksModule } from '../modules/media-links/media-links.module';
import { PlatformMediaModule } from '../modules/platform-media/platform-media.module';
import { PolicyModule } from '../modules/policy/policy.module';
import { ProcessingModule } from '../modules/processing/processing.module';
import { RealtimeModule } from '../modules/realtime/realtime.module';
import { SessionsModule } from '../modules/sessions/sessions.module';
import { SourcesModule } from '../modules/sources/sources.module';
import { LiveTunableSettingsModule } from '../modules/tunable-settings/tunable-settings.module';
import { PrismaModule } from '../infrastructure/database/prisma/prisma.module';
import { RedisModule } from '../infrastructure/redis/redis.module';

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: AppConfig.get().NODE_ENV === 'production' ? 'info' : 'debug',
        redact: {
          paths: [
            'req.headers.authorization',
            'req.body.password',
            'req.body.token',
            'req.body.secret',
            'req.body.url',
            'req.body.email',
          ],
          censor: '[REDACTED]',
        },
        // A clip download carries its signed token in the path: it must not reach the log.
        serializers: { req: highlightMediaSafeRequestLog },
        customProps: (request) => ({
          serviceName: LIVE_SERVICE,
          requestId: request.headers['x-request-id'],
          traceId: request.headers['x-trace-id'],
        }),
      },
    }),
    ThrottlerModule.forRoot(buildThrottlerOptions({ ttl: 60_000, limit: 2500 })),
    RabbitMQModule.forRootAsync({
      useFactory: () => ({
        url: AppConfig.get().RABBITMQ_URL,
        serviceName: 'live-service',
        queuePrefix: 'claw.live',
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
    PolicyModule,
    RealtimeModule,
    SourcesModule,
    ProcessingModule,
    BillingModule,
    SessionsModule,
    HistoryModule,
    EnhanceModule,
    DeletionModule,
    AdminModule,
    HighlightsModule,
    // The highlight worker's gateway and database role. The worker has its own root module.
    HighlightGatewayModule,
    // Chat's link analysis (internal routes, ADR-271).
    MediaLinksModule,
    // The admin-tunable settings of this service (rule 76) and the platform audio/video hand-back.
    LiveTunableSettingsModule,
    PlatformMediaModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: SessionRevocationGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
