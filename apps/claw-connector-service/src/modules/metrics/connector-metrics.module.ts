import { Module } from '@nestjs/common';

import { MetricsController } from './controllers/metrics.controller';
import { ConnectorMetricsService } from './services/connector-metrics.service';

/** One registry per process: other modules import this and register a section on `ConnectorMetricsService`. */
@Module({
  controllers: [MetricsController],
  providers: [ConnectorMetricsService],
  exports: [ConnectorMetricsService],
})
export class ConnectorMetricsModule {}
