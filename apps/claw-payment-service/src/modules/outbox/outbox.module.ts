import { Module } from '@nestjs/common';

import { OutboxRepository } from './repositories/outbox.repository';
import { OutboxPublisherService } from './services/outbox-publisher.service';
import { ScheduledJobsModule } from '../scheduled-jobs/scheduled-jobs.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';

// The publisher is the only thing that moves an outbox row onto the broker.
// Exporting the repository (and not the publisher) keeps writers using the
// transactional enqueue path rather than publishing directly, which is what
// makes the state change and the event inseparable.
@Module({
  imports: [ScheduledJobsModule, TunableSettingsModule],
  providers: [OutboxRepository, OutboxPublisherService],
  exports: [OutboxRepository],
})
export class OutboxModule {}
