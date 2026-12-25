import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { ScheduleModule } from '@nestjs/schedule';
import { RabbitMQModule } from '@claw/shared-rabbitmq';
import { EntitlementsModule } from '@claw/shared-entitlements';
import {
  AuthGuard,
  buildThrottlerOptions,
  RolesGuard,
  SessionRevocationGuard,
} from '@claw/shared-auth';
import type { IncomingMessage } from 'node:http';

import { AppConfig } from './config/app.config';
import { PrismaModule } from '../infrastructure/database/prisma/prisma.module';
import { RedisModule } from '../infrastructure/redis/redis.module';
import { GlobalExceptionFilter } from './filters/global-exception.filter';
import { LoggingInterceptor } from './interceptors/logging.interceptor';
import { HealthModule } from '../modules/health/health.module';
import { AgentModule } from '../modules/agent/agent.module';
import { RecipesModule } from '../modules/recipes/recipes.module';
import { ActivityMemoryModule } from '../modules/activity-memory/activity-memory.module';
import { FleetModule } from '../modules/fleet/fleet.module';
import { MarketplaceModule } from '../modules/marketplace/marketplace.module';
import { ChannelsModule } from '../modules/channels/channels.module';
import { AccountDeletionModule } from '../modules/account-deletion/account-deletion.module';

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
            // Phase A — auth + pairing
            'req.headers.authorization',
            'req.body.password',
            'req.body.refreshToken',
            'req.body.accessToken',
            'req.body.pairingCode',
            'req.body.userCode',
            'req.body.deviceCode',
            'req.body.secret',
            // F099 step 2: a routine secret's value, in and out. Names are not secret.
            'req.body.value',
            'res.body.secrets[*].value',
            'res.body[*].secrets[*].value',
            // F083 channels — the webhook signature header and the owner's derived secret.
            'req.headers["x-claw-signature"]',
            'res.body.secret',
            'res.body.refreshToken',
            'res.body.accessToken',
            'res.body.pairingCode',
            'res.body.tokens.refreshToken',
            'res.body.tokens.accessToken',
            // V2 Stream 11 — capability framework. The propose body
            // carries arbitrary target/payload — both may contain
            // credentials supplied by the user (BROWSER fill of a
            // password field, FILESYSTEM write of an SSH key, etc.).
            // Wildcards catch all top-level keys named password,
            // token, secret, apiKey, privateKey, etc.
            'req.body.target.password',
            'req.body.target.token',
            'req.body.target.secret',
            'req.body.target.apiKey',
            'req.body.target.privateKey',
            'req.body.target.contentBase64',
            'req.body.payload.password',
            'req.body.payload.token',
            'req.body.payload.secret',
            'req.body.payload.apiKey',
            'req.body.payload.privateKey',
            'req.body.payload.contentBase64',
            'req.body.dsl.steps[*].target.password',
            'req.body.dsl.steps[*].target.token',
            'req.body.dsl.steps[*].payload.password',
            'req.body.dsl.steps[*].payload.token',
            'req.body.dsl.steps[*].payload.contentBase64',
            // Capability completion: output may include secrets the
            // provider read off the user's machine (FILESYSTEM.READ on
            // ~/.aws/credentials, BROWSER.EXTRACT of a logged-in page).
            'req.body.result.password',
            'req.body.result.token',
            'req.body.result.contentBase64',
            // SAML assertions
            'req.body.SAMLResponse',
            // Marketplace signatures (not secret per se, but noisy)
            'req.body.signature',
          ],
          censor: '[REDACTED]',
        },
        customProps: (req: IncomingMessage) => ({
          serviceName: 'agent-service',
          requestId: req.headers['x-request-id'] ?? undefined,
          traceId: req.headers['x-trace-id'] ?? undefined,
        }),
      },
    }),
    RabbitMQModule.forRootAsync({
      useFactory: () => ({
        url: process.env['RABBITMQ_URL'] ?? 'amqp://localhost:5672',
        serviceName: 'agent-service',
      }),
    }),
    ThrottlerModule.forRoot(
      buildThrottlerOptions({
        ttl: Number(process.env['THROTTLE_TTL'] ?? 60_000),
        limit: Number(process.env['THROTTLE_LIMIT'] ?? 2500),
      }),
    ),
    ScheduleModule.forRoot(),
    // Global: the settings routes check permissions, and the service cannot start without it.
    EntitlementsModule.forRootAsync({
      useFactory: () => {
        const config = AppConfig.get();
        return {
          authServiceUrl: config.AUTH_SERVICE_URL,
          // Without the token auth-service refuses the lookup and the guard denies: it fails closed.
          interServiceToken: config.INTER_SERVICE_AUTH_TOKEN ?? '',
        };
      },
    }),
    PrismaModule,
    RedisModule,
    HealthModule,
    AgentModule,
    RecipesModule,
    ActivityMemoryModule,
    FleetModule,
    MarketplaceModule,
    ChannelsModule,
    AccountDeletionModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: SessionRevocationGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
