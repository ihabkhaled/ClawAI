import { Module } from '@nestjs/common';

import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { ActorRunClient } from './clients/actor-run.client';
import { MappedReadClient } from './clients/mapped-read.client';
import { VendorReadSettingsService } from './services/vendor-read-settings.service';
import { VendorSpendService } from './services/vendor-spend.service';

/**
 * The parts of paid vendor reads that the search adapters need (the actor client, the money caps and their
 * settings). Kept apart from `VendorReadModule`, which needs the search module, so the two never import each other.
 */
@Module({
  imports: [TunableSettingsModule],
  providers: [ActorRunClient, MappedReadClient, VendorReadSettingsService, VendorSpendService],
  exports: [ActorRunClient, MappedReadClient, VendorReadSettingsService, VendorSpendService],
})
export class VendorCoreModule {}
