import { Global, Module } from '@nestjs/common';
import { PaygMeter } from '@claw/shared-entitlements';

import { AppConfig } from '../../app/config/app.config';

import { ResearchCostEntryRepository } from './repositories/research-cost-entry.repository';
import { ResearchGovernanceConfigRepository } from './repositories/research-governance-config.repository';
import { ResearchPlanLimitRepository } from './repositories/research-plan-limit.repository';
import { DirectResearchMoneyService } from './services/direct-research-money.service';
import { ResearchCallMoneyService } from './services/research-call-money.service';
import { ResearchAdmissionService } from './services/research-admission.service';
import { ResearchGovernanceBootstrapService } from './services/research-governance-bootstrap.service';
import { ResearchGovernanceSettingsService } from './services/research-governance-settings.service';
import { ResearchRunGovernorService } from './services/research-run-governor.service';
import { ResearchSpendService } from './services/research-spend.service';

/**
 * Global: the run manager asks for a depth and the fetch and search paths report
 * what they spent. Depends on no other research module, so any of them can use it.
 */
@Global()
@Module({
  providers: [
    {
      provide: PaygMeter,
      useFactory: (): PaygMeter =>
        new PaygMeter({
          authServiceUrl: AppConfig.get().AUTH_SERVICE_URL,
          interServiceToken: AppConfig.get().INTER_SERVICE_AUTH_TOKEN,
        }),
    },
    DirectResearchMoneyService,
    ResearchCallMoneyService,
    ResearchCostEntryRepository,
    ResearchGovernanceConfigRepository,
    ResearchPlanLimitRepository,
    ResearchGovernanceSettingsService,
    ResearchSpendService,
    ResearchAdmissionService,
    ResearchRunGovernorService,
    ResearchGovernanceBootstrapService,
  ],
  exports: [
    DirectResearchMoneyService,
    ResearchCallMoneyService,
    ResearchCostEntryRepository,
    ResearchGovernanceSettingsService,
    ResearchSpendService,
    ResearchRunGovernorService,
  ],
})
export class ResearchGovernanceModule {}
