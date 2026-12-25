import { Module } from '@nestjs/common';

import { LiveTunableSettingsModule } from '../../tunable-settings/tunable-settings.module';
import { HighlightCostRecordRepository } from './repositories/highlight-cost-record.repository';
import { HighlightCostRecordService } from './services/highlight-cost-record.service';

/**
 * The sweep that sends finished jobs' vendor costs to the plan limit. API and `all` roles only (the
 * highlight worker has no auth credential); the meter comes from the global HighlightBillingModule.
 */
@Module({
  imports: [LiveTunableSettingsModule],
  providers: [HighlightCostRecordRepository, HighlightCostRecordService],
})
export class HighlightCostRecordModule {}
