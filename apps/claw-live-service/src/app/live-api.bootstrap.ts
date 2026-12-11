import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import helmet from 'helmet';
import { raw } from 'express';
import { API_PREFIX } from '@claw/shared-constants';
import { resolveHttpsOptions } from '@claw/shared-utilities';

import {
  HIGHLIGHT_UPLOAD_CHUNK_BODY_LIMIT,
  HIGHLIGHT_UPLOAD_CHUNK_CONTENT_TYPE,
  HIGHLIGHT_UPLOAD_CHUNK_ROUTE,
} from '../modules/highlights/upload/constants/highlight-upload.constants';
import { mountHighlightWorkerGatewayBody } from '../modules/highlights/gateway/utilities/highlight-gateway-body.utility';
import {
  LIVE_CAPTURE_AUDIO_ROUTE,
  LIVE_CAPTURE_BODY_LIMIT,
  LIVE_CAPTURE_CONTENT_TYPE,
} from '../modules/sessions/constants/live-capture.constants';
import { AppModule } from './app.module';
import { AppConfig } from './config/app.config';
import { LIVE_JSON_BODY_LIMIT } from './constants/body-limit.constants';

/** The HTTP service of the `api` and `all` roles. */
export async function bootstrapLiveApi(): Promise<void> {
  const config = AppConfig.get();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    httpsOptions: resolveHttpsOptions(),
    // SSE streams (Live captions, Highlight job progress) stay open for minutes or days and send a
    // heartbeat forever. Without this, httpServer.close() waits for them, the shutdown hooks that
    // follow never run and Docker kills the container after its grace period (exit 137). Clients
    // reconnect with Last-Event-ID.
    forceCloseConnections: true,
  });
  app.useLogger(app.get(Logger));
  app.use(helmet());
  // Browser capture: raw audio/wav for the audio route only (before Nest's JSON parser).
  app.use(
    LIVE_CAPTURE_AUDIO_ROUTE,
    raw({ type: LIVE_CAPTURE_CONTENT_TYPE, limit: LIVE_CAPTURE_BODY_LIMIT }),
  );
  // A video file's chunks (ADR-254): raw octet-stream for that one route, before Nest's JSON parser.
  app.use(
    HIGHLIGHT_UPLOAD_CHUNK_ROUTE,
    raw({ type: HIGHLIGHT_UPLOAD_CHUNK_CONTENT_TYPE, limit: HIGHLIGHT_UPLOAD_CHUNK_BODY_LIMIT }),
  );
  // The highlight worker gateway: token first, then that route's own body ceiling.
  mountHighlightWorkerGatewayBody(app);
  // TD-032: every other body is a short form, so the rest of the service stays at 100 kB.
  app.useBodyParser('json', { limit: LIVE_JSON_BODY_LIMIT });
  app.setGlobalPrefix(API_PREFIX);
  // SIGTERM and SIGINT run the modules' shutdown hooks, so a stopping replica frees its leases at
  // once. Only these two: the no-argument form also traps SIGHUP, SIGUSR2, SIGSEGV and others.
  // Anything that holds a lease or a child process (Live runs, Highlight jobs) releases it in
  // onModuleDestroy or beforeApplicationShutdown, never in onApplicationShutdown: Nest runs that one
  // only after the HTTP server has closed.
  app.enableShutdownHooks(['SIGTERM', 'SIGINT']);

  const origins = config.CORS_ORIGINS?.split(',') ?? [
    `https://${config.CLAW_HOSTNAME}`,
    `https://${config.CLAW_HOSTNAME}:3000`,
  ];
  app.enableCors({
    origin: origins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Request-ID',
      'Accept-Language',
      'X-Chunk-Start-At',
      'Idempotency-Key',
      'Last-Event-ID',
    ],
  });

  await app.listen(config.LIVE_SERVICE_PORT);
}
