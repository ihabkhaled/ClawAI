import { Module } from '@nestjs/common';

import { AuthRepository } from '../auth/repositories/auth.repository';
import { CreditModule } from '../credit/credit.module';
import { PlansModule } from '../plans/plans.module';
import { QuotaModule } from '../quota/quota.module';
import { SystemSettingsModule } from '../system-settings/system-settings.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { DeepResearchInternalController } from './controllers/deep-research-internal.controller';
import { DeepResearchAdmissionRepository } from './repositories/deep-research-admission.repository';
import { DeepResearchExtensionRepository } from './repositories/deep-research-extension.repository';
import { DeepResearchAllowanceService } from './services/deep-research-allowance.service';
import { DeepResearchCreditService } from './services/deep-research-credit.service';
import { DeepResearchExtensionService } from './services/deep-research-extension.service';
import { DeepResearchPricePolicyService } from './services/deep-research-price-policy.service';
import { DeepResearchSubjectService } from './services/deep-research-subject.service';
import { DeepResearchTopUpSweeperService } from './services/deep-research-top-up-sweeper.service';
import { DeepResearchWalletService } from './services/deep-research-wallet.service';

/**
 * Who may start a Deep research job and what pays for it (ADR-307). `AuthRepository` is provided
 * directly, as `CreditModule` does, to avoid importing the auth module's graph.
 */
@Module({
  imports: [QuotaModule, PlansModule, CreditModule, SystemSettingsModule, TunableSettingsModule],
  controllers: [DeepResearchInternalController],
  providers: [
    DeepResearchAdmissionRepository,
    DeepResearchExtensionRepository,
    DeepResearchCreditService,
    DeepResearchPricePolicyService,
    DeepResearchSubjectService,
    DeepResearchWalletService,
    DeepResearchExtensionService,
    DeepResearchTopUpSweeperService,
    DeepResearchAllowanceService,
    AuthRepository,
  ],
  exports: [DeepResearchAllowanceService],
})
export class DeepResearchAllowanceModule {}
