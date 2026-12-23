import { Module } from '@nestjs/common';

import { MetricsController } from './controllers/metrics.controller';
import { FileGenerationMetricsService } from './services/file-generation-metrics.service';

@Module({
  controllers: [MetricsController],
  providers: [FileGenerationMetricsService],
  exports: [FileGenerationMetricsService],
})
export class MetricsModule {}
