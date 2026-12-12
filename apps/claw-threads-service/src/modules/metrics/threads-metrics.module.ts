import { Module } from '@nestjs/common';

import { MetricsController } from './controllers/metrics.controller';
import { ThreadsMetricsService } from './services/threads-metrics.service';

/** One registry per process: other modules import this and register a section on `ThreadsMetricsService`. */
@Module({
  controllers: [MetricsController],
  providers: [ThreadsMetricsService],
  exports: [ThreadsMetricsService],
})
export class ThreadsMetricsModule {}
