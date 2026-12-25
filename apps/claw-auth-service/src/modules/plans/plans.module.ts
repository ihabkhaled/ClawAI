import { Module } from '@nestjs/common';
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

@Module({
  imports: [SystemSettingsModule, TunableSettingsModule],
  controllers: [PlansController, PlansInternalController],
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
  ],
  exports: [
    PlansService,
    PlanCatalogService,
    PlanIntervalPricingService,
    PlanTermsService,
    PlansRepository,
    PlanBillingRepository,
  ],
})
export class PlansModule {}
