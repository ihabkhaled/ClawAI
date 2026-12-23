import { Module } from '@nestjs/common';

import { INCIDENT_METRICS } from '../incidents/constants/incident-tokens.constants';
import { MetricsController } from './controllers/metrics.controller';
import { IncidentMetricsService } from './services/incident-metrics.service';

/** One registry per process. Feature modules import this and inject the INCIDENT_METRICS port. */
@Module({
  controllers: [MetricsController],
  providers: [
    IncidentMetricsService,
    { provide: INCIDENT_METRICS, useExisting: IncidentMetricsService },
  ],
  exports: [IncidentMetricsService, INCIDENT_METRICS],
})
export class IncidentMetricsModule {}
