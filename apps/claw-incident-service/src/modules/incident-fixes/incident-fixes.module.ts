import { Module } from '@nestjs/common';

import { IncidentGuardModule } from '../incident-guard/incident-guard.module';
import { IncidentIngestModule } from '../incident-ingest/incident-ingest.module';
import { INCIDENT_FIX_REVIEW } from '../incidents/constants/incident-tokens.constants';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { HealRunnerController } from './controllers/heal-runner.controller';
import { HealRunnerTokenGuard } from './guards/heal-runner-token.guard';
import { FixRequestRepository } from './repositories/fix-request.repository';
import { FixReviewService } from './services/fix-review.service';
import { FixRunnerService } from './services/fix-runner.service';

/** Fix requests: the runner's claim and result, and the reviewer's decision. Nothing here starts any work. */
@Module({
  imports: [IncidentGuardModule, IncidentIngestModule, TunableSettingsModule],
  controllers: [HealRunnerController],
  providers: [
    FixRequestRepository,
    FixRunnerService,
    FixReviewService,
    HealRunnerTokenGuard,
    { provide: INCIDENT_FIX_REVIEW, useExisting: FixReviewService },
  ],
  exports: [INCIDENT_FIX_REVIEW],
})
export class IncidentFixesModule {}
