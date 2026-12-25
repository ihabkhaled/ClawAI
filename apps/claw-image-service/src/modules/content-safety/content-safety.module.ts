import { type MiddlewareConsumer, Module, type NestModule, RequestMethod } from '@nestjs/common';

import { ImageTunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { GeminiContentJudgeAdapter } from './adapters/gemini-content-judge.adapter';
import {
  CONTENT_JUDGE_PORT,
  CONTENT_SAFETY_PORT,
  MEDIA_START_PATHS,
} from './constants/content-safety.constants';
import { InternalContentCheckController } from './controllers/internal-content-check.controller';
import { ContentSafetyMetricsService } from './services/content-safety-metrics.service';
import { ContentSafetyService } from './services/content-safety.service';
import { trackStartRequest } from './utilities/start-request.utility';

/**
 * The shared content gate (rule 78, item 10). Import this module and inject `CONTENT_SAFETY_PORT`:
 * `constructor(@Inject(CONTENT_SAFETY_PORT) private readonly safety: ContentSafetyPort) {}`.
 */
@Module({
  imports: [ImageTunableSettingsModule],
  controllers: [InternalContentCheckController],
  providers: [
    GeminiContentJudgeAdapter,
    { provide: CONTENT_JUDGE_PORT, useExisting: GeminiContentJudgeAdapter },
    ContentSafetyMetricsService,
    ContentSafetyService,
    { provide: CONTENT_SAFETY_PORT, useExisting: ContentSafetyService },
  ],
  exports: [CONTENT_SAFETY_PORT, ContentSafetyService],
})
export class ContentSafetyModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(trackStartRequest)
      .forRoutes(...MEDIA_START_PATHS.map((path) => ({ path, method: RequestMethod.POST })));
  }
}
