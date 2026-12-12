import { Module } from '@nestjs/common';

import { MetricsController } from './controllers/metrics.controller';
import { RoutingMetricsService } from './services/routing-metrics.service';

/** One registry per process: other modules import this and register a section on `RoutingMetricsService`. */
@Module({
  controllers: [MetricsController],
  providers: [RoutingMetricsService],
  exports: [RoutingMetricsService],
})
export class RoutingMetricsModule {}
