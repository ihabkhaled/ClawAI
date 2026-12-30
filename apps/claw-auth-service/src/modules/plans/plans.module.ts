import { Module } from '@nestjs/common';
import { ConnectorPolicyClient } from '../credit/clients/connector-policy.client';
import { SystemSettingsModule } from '../system-settings/system-settings.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { PlansController } from './controllers/plans.controller';
import { PlansInternalController } from './controllers/plans-internal.controller';
import { PlanTermsService } from './services/plan-terms.service';
import { PlansService } from './services/plans.service';
import { PlanCatalogService } from './services/plan-catalog.service';
import { PlanIntervalPricingService } from './services/plan-interval-pricing.service';
import { PlansRepository } from './repositories/plans.repository';
import { PlanBillingRepository } from './repositories/plan-billing.repository';
import { BuyerPriceRepository } from './repositories/buyer-price.repository';
import { BuyerPriceService } from './services/buyer-price.service';
import { ExposedModelClient } from './clients/exposed-model.client';
import { ModelTokenPriceClient } from './clients/model-token-price.client';
import { PlanAffordabilityController } from './controllers/plan-affordability.controller';
import { PlanAffordabilityRepository } from './repositories/plan-affordability.repository';
import { PlanAffordabilityService } from './services/plan-affordability.service';

@Module({
  imports: [SystemSettingsModule, TunableSettingsModule],
  controllers: [PlansController, PlansInternalController, PlanAffordabilityController],
  providers: [
    PlansService,
    PlanCatalogService,
    BuyerPriceService,
    BuyerPriceRepository,
    PlanIntervalPricingService,
    PlanTermsService,
    PlansRepository,
    PlanBillingRepository,
    ExposedModelClient,
    ModelTokenPriceClient,
    PlanAffordabilityRepository,
    PlanAffordabilityService,
    // Stateless (Redis-cached); importing CreditModule here would close a cycle.
    ConnectorPolicyClient,
  ],
  exports: [
    PlanAffordabilityService,
    PlansService,
    PlanCatalogService,
    PlanIntervalPricingService,
    PlanTermsService,
    PlansRepository,
    PlanBillingRepository,
  ],
})
export class PlansModule {}
