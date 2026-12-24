import { Module } from '@nestjs/common';

import { IncidentGuardModule } from '../incident-guard/incident-guard.module';
import { INCIDENT_KEYS } from '../incidents/constants/incident-tokens.constants';
import { IncidentMetricsModule } from '../metrics/incident-metrics.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { IncidentKeysController } from './controllers/incident-keys.controller';
import { IncidentKeyGateManager } from './managers/incident-key-gate.manager';
import { IncidentKeyRepository } from './repositories/incident-key.repository';
import { IncidentKeyLookupService } from './services/incident-key-lookup.service';
import { IncidentKeysService } from './services/incident-keys.service';

/** Installation keys: register, rotate, revoke, and the lookup the ingest verifies a batch with. */
@Module({
  imports: [IncidentGuardModule, IncidentMetricsModule, TunableSettingsModule],
  controllers: [IncidentKeysController],
  providers: [
    IncidentKeyGateManager,
    IncidentKeyLookupService,
    IncidentKeyRepository,
    IncidentKeysService,
    { provide: INCIDENT_KEYS, useExisting: IncidentKeyLookupService },
  ],
  exports: [INCIDENT_KEYS],
})
export class IncidentKeysModule {}
