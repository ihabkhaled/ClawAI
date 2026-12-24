import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';

import { INCIDENT_EVENTS_STORED_PATTERN } from '../../incidents/constants/incident-queue.constants';
import { IncidentGroupingService } from '../services/incident-grouping.service';

/** A thrown message is retried three times with backoff by the shared module, then dead-lettered (24 h TTL). */
@Injectable()
export class IncidentEventsStoredConsumer implements OnModuleInit {
  private readonly logger = new Logger(IncidentEventsStoredConsumer.name);

  constructor(
    private readonly rabbit: RabbitMQService,
    private readonly grouping: IncidentGroupingService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.rabbit.subscribe(INCIDENT_EVENTS_STORED_PATTERN, async (message) => {
      try {
        await this.grouping.handle(message);
      } catch (error) {
        this.logger.error(
          `onEventsStored: failed (${error instanceof Error ? error.name : 'unknown'})`,
        );
        // Fixed text: the shared module logs this message, and nothing from the payload may reach a log.
        throw new Error('Incident grouping failed');
      }
    });
  }
}
