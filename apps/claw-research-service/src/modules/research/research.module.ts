import { Module } from '@nestjs/common';

import { FetchModule } from '../fetch/fetch.module';
import { MediaModule } from '../media/media.module';
import { PlatformsModule } from '../platforms/platforms.module';
import { ScrapeModule } from '../scrape/scrape.module';
import { SearchModule } from '../search/search.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { ResearchInternalController } from './controllers/research-internal.controller';
import { ResearchController } from './controllers/research.controller';
import { MultiQuerySearchManager } from './managers/multi-query-search.manager';
import { ResearchManager } from './managers/research.manager';
import { ResearchProgressPublisher } from './managers/research-progress-publisher.service';
import { SiteAuditManager } from './managers/site-audit.manager';
import { SiteCrawlManager } from './managers/site-crawl.manager';
import { ResearchRunRepository } from './repositories/research-run.repository';
import { ResearchSourceRepository } from './repositories/research-source.repository';
import { CitationsInternalController } from '../validation/controllers/citations-internal.controller';
import { ResearchClaimRepository } from '../validation/repositories/research-claim.repository';
import { ClaimModelClient } from '../validation/clients/claim-model.client';
import { ClaimModelAssessmentManager } from '../validation/managers/claim-model-assessment.manager';
import { ClaimModelLedgerRepository } from '../validation/repositories/claim-model-ledger.repository';
import { CitationVerificationService } from '../validation/services/citation-verification.service';
import { ResearchEvidenceStoreService } from './services/research-evidence-store.service';
import { ResearchSourceRetentionService } from './services/research-source-retention.service';
import { ResearchService } from './services/research.service';

@Module({
  imports: [
    SearchModule,
    FetchModule,
    ScrapeModule,
    PlatformsModule,
    MediaModule,
    TunableSettingsModule,
  ],
  controllers: [ResearchController, ResearchInternalController, CitationsInternalController],
  providers: [
    ResearchRunRepository,
    ResearchSourceRepository,
    ResearchClaimRepository,
    CitationVerificationService,
    ClaimModelClient,
    ClaimModelLedgerRepository,
    ClaimModelAssessmentManager,
    ResearchEvidenceStoreService,
    ResearchSourceRetentionService,
    MultiQuerySearchManager,
    ResearchManager,
    ResearchProgressPublisher,
    SiteCrawlManager,
    SiteAuditManager,
    ResearchService,
  ],
  exports: [ResearchManager, ResearchService, SiteCrawlManager],
})
export class ResearchModule {}
