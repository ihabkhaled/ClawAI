import { Module } from '@nestjs/common';

import { FetchModule } from '../fetch/fetch.module';
import { ResearchBrowserProbeClient } from './clients/research-browser-probe.client';
import { HealthController } from './health.controller';
import { ResearchHealthService } from './services/research-health.service';

@Module({
  imports: [FetchModule],
  controllers: [HealthController],
  providers: [ResearchHealthService, ResearchBrowserProbeClient],
})
export class HealthModule {}
