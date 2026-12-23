import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import helmet from 'helmet';
import { API_PREFIX } from '@claw/shared-constants';
import { CachedSettingsReader } from '@claw/shared-settings';
import { resolveHttpsOptions } from '@claw/shared-utilities';

import { AppModule } from './app/app.module';
import { AppConfig } from './app/config/app.config';
import {
  applyBodyReadDeadline,
  isDeadlineServer,
} from './app/utilities/body-read-deadline.utility';
import { isIncidentEventsJson } from './app/utilities/incident-events-body.utility';
import {
  INCIDENT_BODY_CEILING_BYTES,
  INCIDENT_FORM_BODY_BYTES,
} from './modules/incidents/constants/incident-event-contract.constants';
import { incidentSettingsRegistry } from './modules/tunable-settings/settings/incident.settings';

async function bootstrap(): Promise<void> {
  const config = AppConfig.validate();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    // Only the two parsers below exist: no form bodies, and no default JSON parser in front of the raw one.
    bodyParser: false,
    httpsOptions: resolveHttpsOptions(),
  });
  // First the raw one: the batch route gets the signed bytes untouched. `inflate: false` refuses compressed bodies,
  // so a small body can never expand past the cap (ADV-059).
  app.useBodyParser('raw', {
    limit: INCIDENT_BODY_CEILING_BYTES,
    inflate: false,
    type: isIncidentEventsJson,
  });
  app.useBodyParser('json', { limit: INCIDENT_FORM_BODY_BYTES, inflate: false });
  app.useLogger(app.get(Logger));
  app.use(helmet());
  app.setGlobalPrefix(API_PREFIX);

  const origins = config.CORS_ORIGINS?.split(',') ?? [
    `https://${config.CLAW_HOSTNAME}`,
    `https://${config.CLAW_HOSTNAME}:3000`,
  ];
  app.enableCors({
    origin: origins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID'],
  });

  await app.listen(config.INCIDENT_SERVICE_PORT);
  // A client that trickles a body must lose the connection (F07). Read once, here: the server exists before settings do.
  const server: unknown = app.getHttpServer();
  if (!isDeadlineServer(server))
    throw new TypeError('the HTTP server has no request deadline to set');
  applyBodyReadDeadline(
    server,
    app.get(CachedSettingsReader).get(incidentSettingsRegistry.settings.bodyReadTimeoutSeconds),
  );
}

void bootstrap();
