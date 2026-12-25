import { Global, Module } from '@nestjs/common';

import { MetricsController } from './controllers/metrics.controller';
import { ChatMediaMetricsService } from './services/chat-media-metrics.service';
import { OldEngineUseService } from './services/old-engine-use.service';

/** Global so any manager can record without importing the module (one registry per process). */
@Global()
@Module({
  controllers: [MetricsController],
  providers: [ChatMediaMetricsService, OldEngineUseService],
  exports: [ChatMediaMetricsService, OldEngineUseService],
})
export class MetricsModule {}
