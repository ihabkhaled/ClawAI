import { Module } from '@nestjs/common';

import { MetricsController } from './controllers/metrics.controller';
import { ThreadGenerationMetricsService } from './services/thread-generation-metrics.service';

/** One registry per process: other modules import this and register a section on `ThreadGenerationMetricsService`. */
@Module({
  controllers: [MetricsController],
  providers: [ThreadGenerationMetricsService],
  exports: [ThreadGenerationMetricsService],
})
export class ThreadGenerationMetricsModule {}
