import { Module } from '@nestjs/common';

import { MetricsController } from './controllers/metrics.controller';
import { LiveMetricsService } from './services/live-metrics.service';

/** Other modules import this and register a section on `LiveMetricsService`. */
@Module({
  controllers: [MetricsController],
  providers: [LiveMetricsService],
  exports: [LiveMetricsService],
})
export class MetricsModule {}
