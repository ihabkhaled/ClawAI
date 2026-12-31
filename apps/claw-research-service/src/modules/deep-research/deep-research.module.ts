import { Module } from '@nestjs/common';

import { FetchModule } from '../fetch/fetch.module';
import { PlatformsModule } from '../platforms/platforms.module';
import { ResearchPlatformRepository } from '../platforms/repositories/research-platform.repository';
import { ResearchRunRepository } from '../research/repositories/research-run.repository';
import { ResearchSourceRepository } from '../research/repositories/research-source.repository';
import { ResearchEvidenceStoreService } from '../research/services/research-evidence-store.service';
import { SearchModule } from '../search/search.module';
import { FreeDiscoveryModule } from '../free-discovery/free-discovery.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { ClaimModelClient } from '../validation/clients/claim-model.client';
import { ClaimModelLedgerRepository } from '../validation/repositories/claim-model-ledger.repository';
import { ResearchClaimRepository } from '../validation/repositories/research-claim.repository';
import { DeepResearchAdminController } from './controllers/deep-research-admin.controller';
import { DeepResearchDashboardController } from './controllers/deep-research-dashboard.controller';
import { DeepResearchController } from './controllers/deep-research.controller';
import { DeepShareSuspensionConsumer } from './consumers/deep-share-suspension.consumer';
import { DeepShareAdminController } from './controllers/deep-share-admin.controller';
import { DeepShareThrottleGuard } from './guards/deep-share-throttle.guard';
import { DeepShareController } from './controllers/deep-share.controller';
import { PublicDeepShareController } from './controllers/public-deep-share.controller';
import { ResearchJobShareRepository } from './repositories/research-job-share.repository';
import { DeepShareService } from './services/deep-share.service';
import { DeepResearchInternalController } from './controllers/deep-research-internal.controller';
import { DeepShareOwnerClient } from './clients/deep-share-owner.client';
import { DeepAllowanceClient } from './clients/deep-allowance.client';
import { DeepReportRateClient } from './clients/deep-report-rate.client';
import { DeepWriterPreflightClient } from './clients/deep-writer-preflight.client';
import { DeepJobEndManager } from './managers/deep-job-end.manager';
import { ResearchPublicArtifactRepository } from './repositories/research-public-artifact.repository';
import { DeepReuseService } from './services/deep-reuse.service';
import { DeepJobEnder } from './services/deep-job-ender';
import { DeepAdmissionLimitsService } from './services/deep-admission-limits.service';
import { DeepJobEventsService } from './services/deep-job-events.service';
import { DeepJobSettlementService } from './services/deep-job-settlement.service';
import { DeepJobSettlementLoopService } from './services/deep-job-settlement-loop.service';
import { DeepResearchEvidenceController } from './controllers/deep-research-evidence.controller';
import { DeepJobAcademicManager } from './managers/deep-job-academic.manager';
import { DeepJobEnginesManager } from './managers/deep-job-engines.manager';
import { DeepJobFinalizeManager } from './managers/deep-job-finalize.manager';
import { DeepJobGapsManager } from './managers/deep-job-gaps.manager';
import { DeepJobHandoverManager } from './managers/deep-job-handover.manager';
import { DeepJobNotesManager } from './managers/deep-job-notes.manager';
import { DeepJobOptionsManager } from './managers/deep-job-options.manager';
import { DeepJobVideoManager } from './managers/deep-job-video.manager';
import { DeepJobPauseManager } from './managers/deep-job-pause.manager';
import { DeepJobPagesManager } from './managers/deep-job-pages.manager';
import { DeepJobPlannerManager } from './managers/deep-job-planner.manager';
import { DeepJobSearchManager } from './managers/deep-job-search.manager';
import { VendorCoreModule } from '../vendor-read/vendor-core.module';
import { CatalogModule } from '../catalog/catalog.module';
import { PlatformContentModule } from '../platform-content/platform-content.module';
import { VendorReadModule } from '../vendor-read/vendor-read.module';
import { DeepJobFreeSourcesManager } from './managers/deep-job-free-sources.manager';
import { DeepJobSocialManager } from './managers/deep-job-social.manager';
import { DeepJobSliceManager } from './managers/deep-job-slice.manager';
import { DeepJobWorkerManager } from './managers/deep-job-worker.manager';
import { ResearchDisclosureConsentRepository } from './repositories/research-disclosure-consent.repository';
import { DeepDisclosureService } from './services/deep-disclosure.service';
import { ResearchJobEvidenceRepository } from './repositories/research-job-evidence.repository';
import { VendorDaySpendPort } from './ports/vendor-day-spend.port';
import { ResearchJobDashboardRepository } from './repositories/research-job-dashboard.repository';
import { ResearchJobGaugesRepository } from './repositories/research-job-gauges.repository';
import { ResearchJobSettingsRepository } from './repositories/research-job-settings.repository';
import { ResearchJobSourceRepository } from './repositories/research-job-source.repository';
import { ResearchJobListRepository } from './repositories/research-job-list.repository';
import { ResearchJobSourceViewRepository } from './repositories/research-job-source-view.repository';
import { ResearchJobRepository } from './repositories/research-job.repository';
import { ResearchJobPauseRepository } from './repositories/research-job-pause.repository';
import { ResearchJobChargeRepository } from './repositories/research-job-charge.repository';
import { ResearchJobReportChargeRepository } from './repositories/research-job-report-charge.repository';
import { DeepJobLedgerService } from './services/deep-job-ledger.service';
import { DeepReportFundingService } from './services/deep-report-funding.service';
import { DeepJobMoneyService } from './services/deep-job-money.service';
import { DeepJobEvidenceService } from './services/deep-job-evidence.service';
import { DeepJobReportWritebackService } from './services/deep-job-report-writeback.service';
import { DeepJobSourcesReadyService } from './services/deep-job-sources-ready.service';
import { DeepModelCallService } from './services/deep-model-call.service';
import { DeepPlannerLimitsService } from './services/deep-planner-limits.service';
import { DeepDashboardService } from './services/deep-dashboard.service';
import { DeepGaugesService } from './services/deep-gauges.service';
import { DeepVendorLedgerSpendService } from './services/deep-vendor-ledger-spend.service';
import { DeepVendorLiveSpendService } from './services/deep-vendor-live-spend.service';
import { DeepResearchAdmissionService } from './services/deep-research-admission.service';
import { DeepResearchFactsService } from './services/deep-research-facts.service';
import { DeepJobNoticeService } from './services/deep-job-notice.service';
import { DeepJobDecisionsService } from './services/deep-job-decisions.service';
import { DeepResearchJobsService } from './services/deep-research-jobs.service';
import { DeepResearchPacerService } from './services/deep-research-pacer.service';
import { DeepResearchSettingsService } from './services/deep-research-settings.service';
import { DeepWorkerFetchGate } from './services/deep-worker-fetch-gate.service';
import { DeepWorkerHostGate } from './services/deep-worker-host-gate.service';
import { DeepWorkerLimitsService } from './services/deep-worker-limits.service';

/**
 * Background research jobs (ADR-253). Search and fetch go through the shared
 * services, so their providers, breaker, allowance, SSRF and robots rules apply.
 * The platform, run, source and claim repositories hold no state, so this module
 * provides its own instances.
 */
@Module({
  imports: [
    SearchModule,
    FetchModule,
    PlatformsModule,
    TunableSettingsModule,
    FreeDiscoveryModule,
    VendorReadModule,
    VendorCoreModule,
    PlatformContentModule,
    CatalogModule,
  ],
  controllers: [
    DeepResearchController,
    DeepResearchInternalController,
    DeepResearchAdminController,
    DeepResearchEvidenceController,
    DeepResearchDashboardController,
    DeepShareController,
    DeepShareAdminController,
    PublicDeepShareController,
  ],
  providers: [
    ResearchPlatformRepository,
    ResearchRunRepository,
    ResearchSourceRepository,
    ResearchClaimRepository,
    ResearchEvidenceStoreService,
    ResearchJobRepository,
    ResearchJobPauseRepository,
    DeepJobPauseManager,
    DeepJobDecisionsService,
    ResearchJobChargeRepository,
    ResearchJobReportChargeRepository,
    DeepReportRateClient,
    DeepReportFundingService,
    DeepJobLedgerService,
    DeepJobMoneyService,
    ResearchJobListRepository,
    ResearchJobSourceViewRepository,
    ResearchJobSourceRepository,
    ResearchJobSettingsRepository,
    DeepResearchSettingsService,
    DeepWorkerLimitsService,
    DeepWorkerFetchGate,
    DeepWorkerHostGate,
    DeepAdmissionLimitsService,
    DeepAllowanceClient,
    DeepWriterPreflightClient,
    DeepJobEventsService,
    DeepJobSettlementService,
    DeepJobSettlementLoopService,
    DeepJobEndManager,
    DeepReuseService,
    ResearchPublicArtifactRepository,
    // The hand-over sweep and the report write-back end a job through the one end manager (settlement included).
    { provide: DeepJobEnder, useExisting: DeepJobEndManager },
    ResearchJobDashboardRepository,
    DeepVendorLedgerSpendService,
    { provide: VendorDaySpendPort, useClass: DeepVendorLiveSpendService },
    DeepDashboardService,
    ResearchJobGaugesRepository,
    DeepGaugesService,
    DeepResearchFactsService,
    ResearchDisclosureConsentRepository,
    DeepDisclosureService,
    DeepResearchAdmissionService,
    DeepResearchJobsService,
    ResearchJobShareRepository,
    DeepShareOwnerClient,
    DeepShareService,
    DeepShareThrottleGuard,
    DeepShareSuspensionConsumer,
    DeepResearchPacerService,
    DeepJobEnginesManager,
    DeepJobSearchManager,
    DeepJobAcademicManager,
    DeepJobSocialManager,
    DeepJobFreeSourcesManager,
    DeepJobPagesManager,
    DeepJobOptionsManager,
    DeepJobVideoManager,
    DeepJobSliceManager,
    ClaimModelClient,
    ClaimModelLedgerRepository,
    ResearchJobEvidenceRepository,
    DeepPlannerLimitsService,
    DeepModelCallService,
    DeepJobPlannerManager,
    DeepJobNotesManager,
    DeepJobGapsManager,
    DeepJobSourcesReadyService,
    DeepJobHandoverManager,
    DeepJobEvidenceService,
    DeepJobReportWritebackService,
    DeepJobNoticeService,
    DeepJobFinalizeManager,
    DeepJobWorkerManager,
  ],
})
export class DeepResearchModule {}
