import { Module } from '@nestjs/common';
import { LIVE_SERVICE } from '@claw/shared-constants';
import { LoggerModule } from 'nestjs-pino';

import { PrismaModule } from '../infrastructure/database/prisma/prisma.module';
import { HighlightCopyModule } from '../modules/highlights/copy/highlight-copy.module';
import { HighlightEngineModule } from '../modules/highlights/engine/highlight-engine.module';
import { HighlightPolicyModule } from '../modules/highlights/policy/highlight-policy.module';
import { HighlightRenderModule } from '../modules/highlights/render/highlight-render.module';
import { HighlightSelectionModule } from '../modules/highlights/selection/highlight-selection.module';
import { HighlightUploadCheckModule } from '../modules/highlights/upload-check/highlight-upload-check.module';
import { HighlightWorkerPipelineModule } from '../modules/highlights/worker/highlight-worker-pipeline.module';
import { AppConfig } from './config/app.config';

/**
 * The root module of the `highlight-worker` role (ADR-237). No HTTP server, no route and no guard;
 * no RabbitMQ, no Redis, no entitlements, no Live Intelligence module and no gateway. Its database
 * client connects with the restricted role. Everything else goes through the API's gateway.
 */
@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: AppConfig.get().NODE_ENV === 'production' ? 'info' : 'debug',
        customProps: () => ({ serviceName: LIVE_SERVICE }),
      },
    }),
    PrismaModule,
    HighlightWorkerPipelineModule,
    HighlightEngineModule,
    HighlightPolicyModule,
    HighlightSelectionModule,
    HighlightCopyModule,
    HighlightRenderModule,
    HighlightUploadCheckModule,
  ],
})
export class HighlightWorkerModule {}
