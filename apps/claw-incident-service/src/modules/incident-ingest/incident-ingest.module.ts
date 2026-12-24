import { Module } from '@nestjs/common';

import { IncidentGroupingModule } from '../incident-grouping/incident-grouping.module';
import { IncidentGuardModule } from '../incident-guard/incident-guard.module';
import { IncidentKeysModule } from '../incident-keys/incident-keys.module';
import { INCIDENT_SANITIZER } from '../incidents/constants/incident-tokens.constants';
import { IncidentMetricsModule } from '../metrics/incident-metrics.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { IncidentIngestController } from './controllers/incident-ingest.controller';
import { IncidentAuthenticityManager } from './managers/incident-authenticity.manager';
import { IncidentBatchManager } from './managers/incident-batch.manager';
import { IncidentEventRepository } from './repositories/incident-event.repository';
import { IncidentIngestService } from './services/incident-ingest.service';
import { IncidentRefusalService } from './services/incident-refusal.service';
import { IncidentSanitizerService } from './services/incident-sanitizer.service';

@Module({
  imports: [
    IncidentGuardModule,
    IncidentKeysModule,
    IncidentGroupingModule,
    IncidentMetricsModule,
    TunableSettingsModule,
  ],
  controllers: [IncidentIngestController],
  providers: [
    IncidentAuthenticityManager,
    IncidentBatchManager,
    IncidentEventRepository,
    IncidentIngestService,
    IncidentRefusalService,
    IncidentSanitizerService,
    { provide: INCIDENT_SANITIZER, useExisting: IncidentSanitizerService },
  ],
  exports: [INCIDENT_SANITIZER],
})
export class IncidentIngestModule {}
