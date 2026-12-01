import { Global, Module } from '@nestjs/common';

import { MetricsController } from './controllers/metrics.controller';
import { ResearchMetricsService } from './services/research-metrics.service';

/** Global so any service can record without importing the module (one registry per process). */
@Global()
@Module({
  controllers: [MetricsController],
  providers: [ResearchMetricsService],
  exports: [ResearchMetricsService],
})
export class MetricsModule {}
