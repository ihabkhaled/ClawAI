import { Module } from '@nestjs/common';

import { FetchModule } from '../fetch/fetch.module';
import { PlatformsModule } from '../platforms/platforms.module';
import { ResearchPlatformRepository } from '../platforms/repositories/research-platform.repository';
import { ResearchRunRepository } from '../research/repositories/research-run.repository';
import { ResearchSourceRepository } from '../research/repositories/research-source.repository';
import { ResearchEvidenceStoreService } from '../research/services/research-evidence-store.service';
import { ResearchAccessGuard } from '../runtime-crawl/guards/research-access.guard';
import { SearchModule } from '../search/search.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { ClaimModelClient } from '../validation/clients/claim-model.client';
import { ClaimModelLedgerRepository } from '../validation/repositories/claim-model-ledger.repository';
import { ResearchClaimRepository } from '../validation/repositories/research-claim.repository';
import { DeepResearchAdminController } from './controllers/deep-research-admin.controller';
import { DeepResearchController } from './controllers/deep-research.controller';
import { DeepJobAcademicManager } from './managers/deep-job-academic.manager';
import { DeepJobFinalizeManager } from './managers/deep-job-finalize.manager';
import { DeepJobPagesManager } from './managers/deep-job-pages.manager';
import { DeepJobReportManager } from './managers/deep-job-report.manager';
import { DeepJobSearchManager } from './managers/deep-job-search.manager';
import { DeepJobSliceManager } from './managers/deep-job-slice.manager';
import { DeepJobWorkerManager } from './managers/deep-job-worker.manager';
import { ResearchJobSettingsRepository } from './repositories/research-job-settings.repository';
import { ResearchJobSourceRepository } from './repositories/research-job-source.repository';
import { ResearchJobListRepository } from './repositories/research-job-list.repository';
import { ResearchJobSourceViewRepository } from './repositories/research-job-source-view.repository';
import { ResearchJobRepository } from './repositories/research-job.repository';
import { DeepResearchAdmissionService } from './services/deep-research-admission.service';
import { DeepResearchFactsService } from './services/deep-research-facts.service';
import { DeepJobNoticeService } from './services/deep-job-notice.service';
import { DeepResearchJobsService } from './services/deep-research-jobs.service';
import { DeepResearchPacerService } from './services/deep-research-pacer.service';
import { DeepResearchSettingsService } from './services/deep-research-settings.service';
import { DeepWorkerFetchGate } from './services/deep-worker-fetch-gate.service';
import { DeepWorkerLimitsService } from './services/deep-worker-limits.service';

/**
 * Background research jobs (ADR-253). Search and fetch go through the shared
 * services, so their providers, breaker, allowance, SSRF and robots rules apply.
 * The platform, run, source and claim repositories hold no state, so this module
 * provides its own instances.
 */
@Module({
  imports: [SearchModule, FetchModule, PlatformsModule, TunableSettingsModule],
  controllers: [DeepResearchController, DeepResearchAdminController],
  providers: [
    ResearchAccessGuard,
    ResearchPlatformRepository,
    ResearchRunRepository,
    ResearchSourceRepository,
    ResearchClaimRepository,
    ResearchEvidenceStoreService,
    ResearchJobRepository,
    ResearchJobListRepository,
    ResearchJobSourceViewRepository,
    ResearchJobSourceRepository,
    ResearchJobSettingsRepository,
    DeepResearchSettingsService,
    DeepWorkerLimitsService,
    DeepWorkerFetchGate,
    DeepResearchFactsService,
    DeepResearchAdmissionService,
    DeepResearchJobsService,
    DeepResearchPacerService,
    DeepJobSearchManager,
    DeepJobAcademicManager,
    DeepJobPagesManager,
    DeepJobSliceManager,
    ClaimModelClient,
    ClaimModelLedgerRepository,
    DeepJobReportManager,
    DeepJobNoticeService,
    DeepJobFinalizeManager,
    DeepJobWorkerManager,
  ],
})
export class DeepResearchModule {}
