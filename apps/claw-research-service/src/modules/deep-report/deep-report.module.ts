import { Module } from '@nestjs/common';

import { DeepShareOwnerClient } from '../deep-research/clients/deep-share-owner.client';
import { DeepShareThrottleGuard } from '../deep-research/guards/deep-share-throttle.guard';
import { ResearchJobShareRepository } from '../deep-research/repositories/research-job-share.repository';
import { ResearchJobRepository } from '../deep-research/repositories/research-job.repository';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { ClaimModelClient } from '../validation/clients/claim-model.client';
import { DeepReportController } from './controllers/deep-report.controller';
import { SharedReportTranslationController } from './controllers/shared-report-translation.controller';
import { DeepReportRepository } from './repositories/deep-report.repository';
import { DeepReportTranslationCache } from './services/deep-report-translation-cache.service';
import { DeepReportTranslationService } from './services/deep-report-translation.service';
import { DeepReportService } from './services/deep-report.service';
import { SharedReportTranslationService } from './services/shared-report-translation.service';

/**
 * The owner's finished Deep research report: edit it and read it translated. The job repository and the model client
 * hold no state the worker shares, so this module provides its own instances.
 */
@Module({
  imports: [TunableSettingsModule],
  controllers: [DeepReportController, SharedReportTranslationController],
  providers: [
    ResearchJobRepository,
    DeepReportRepository,
    ClaimModelClient,
    DeepReportService,
    DeepReportTranslationService,
    DeepReportTranslationCache,
    ResearchJobShareRepository,
    DeepShareThrottleGuard,
    DeepShareOwnerClient,
    SharedReportTranslationService,
  ],
})
export class DeepReportModule {}
