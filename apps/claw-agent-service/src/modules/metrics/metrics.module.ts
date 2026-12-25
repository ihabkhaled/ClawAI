import { Module } from '@nestjs/common';

import { MetricsController } from './controllers/metrics.controller';
import { AgentMetricsService } from './services/agent-metrics.service';

/** Other modules import this and register a section on `AgentMetricsService`. */
@Module({
  controllers: [MetricsController],
  providers: [AgentMetricsService],
  exports: [AgentMetricsService],
})
export class MetricsModule {}
