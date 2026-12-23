import { Module } from '@nestjs/common';

import { MetricsController } from './controllers/metrics.controller';
import { WorkspaceMetricsService } from './services/workspace-metrics.service';

/** Other modules import this and register a section on `WorkspaceMetricsService`. */
@Module({
  controllers: [MetricsController],
  providers: [WorkspaceMetricsService],
  exports: [WorkspaceMetricsService],
})
export class MetricsModule {}
