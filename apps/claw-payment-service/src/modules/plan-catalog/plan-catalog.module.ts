import { Module } from '@nestjs/common';

import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { PlanCatalogClient } from './plan-catalog.client';

@Module({
  imports: [TunableSettingsModule],
  providers: [PlanCatalogClient],
  exports: [PlanCatalogClient],
})
export class PlanCatalogModule {}
