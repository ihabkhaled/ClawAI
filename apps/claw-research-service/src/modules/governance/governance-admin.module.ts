import { Module } from '@nestjs/common';

import { SearchModule } from '../search/search.module';
import { ResearchGovernanceController } from './controllers/research-governance.controller';
import { ResearchCostReportService } from './services/research-cost-report.service';
import { ResearchProviderHealthReportService } from './services/research-provider-health-report.service';

/** The admin API. Apart from the core module because it reads the search module's health. */
@Module({
  imports: [SearchModule],
  controllers: [ResearchGovernanceController],
  providers: [ResearchCostReportService, ResearchProviderHealthReportService],
})
export class ResearchGovernanceAdminModule {}
