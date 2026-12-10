import { Module } from '@nestjs/common';

import { RuntimeSettingsModule } from '../runtime-settings/runtime-settings.module';
import { RetentionScheduler } from './managers/retention-scheduler.manager';
import { RetentionRepository } from './repositories/retention.repository';
import { RetentionService } from './services/retention.service';

@Module({
  imports: [RuntimeSettingsModule],
  providers: [RetentionScheduler, RetentionService, RetentionRepository],
})
export class RetentionModule {}
