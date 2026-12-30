import { Module } from '@nestjs/common';

import { ResearchJobRepository } from '../deep-research/repositories/research-job.repository';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { ClaimModelClient } from '../validation/clients/claim-model.client';
import { DeepReportController } from './controllers/deep-report.controller';
import { DeepReportRepository } from './repositories/deep-report.repository';
import { DeepReportTranslationService } from './services/deep-report-translation.service';
import { DeepReportService } from './services/deep-report.service';

/**
 * The owner's finished Deep research report: edit it and read it translated. The job repository and the model client
 * hold no state the worker shares, so this module provides its own instances.
 */
@Module({
  imports: [TunableSettingsModule],
  controllers: [DeepReportController],
  providers: [
    ResearchJobRepository,
    DeepReportRepository,
    ClaimModelClient,
    DeepReportService,
    DeepReportTranslationService,
  ],
})
export class DeepReportModule {}
