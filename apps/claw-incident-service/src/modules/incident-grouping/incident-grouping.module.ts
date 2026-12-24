import { Module } from '@nestjs/common';

import { IncidentGuardModule } from '../incident-guard/incident-guard.module';
import { INCIDENT_QUEUE } from '../incidents/constants/incident-tokens.constants';
import { IncidentMetricsModule } from '../metrics/incident-metrics.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { IncidentEventsStoredConsumer } from './consumers/incident-events-stored.consumer';
import { IncidentCardinalityRepository } from './repositories/incident-cardinality.repository';
import { IncidentGroupingRepository } from './repositories/incident-grouping.repository';
import { IncidentRetentionRepository } from './repositories/incident-retention.repository';
import { IncidentSweepLockRepository } from './repositories/incident-sweep-lock.repository';
import { IncidentGroupingService } from './services/incident-grouping.service';
import { IncidentQueueService } from './services/incident-queue.service';
import { IncidentSweepService } from './services/incident-sweep.service';

@Module({
  imports: [IncidentGuardModule, IncidentMetricsModule, TunableSettingsModule],
  providers: [
    IncidentCardinalityRepository,
    IncidentGroupingRepository,
    IncidentRetentionRepository,
    IncidentSweepLockRepository,
    IncidentGroupingService,
    IncidentQueueService,
    { provide: INCIDENT_QUEUE, useExisting: IncidentQueueService },
    IncidentSweepService,
    IncidentEventsStoredConsumer,
  ],
  exports: [INCIDENT_QUEUE],
})
export class IncidentGroupingModule {}
