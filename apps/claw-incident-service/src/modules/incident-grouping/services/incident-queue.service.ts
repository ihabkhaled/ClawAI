import { Inject, Injectable, Logger } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';

import { INCIDENT_BATCH_CEILING } from '../../incidents/constants/incident-event-contract.constants';
import { INCIDENT_EVENTS_STORED_PATTERN } from '../../incidents/constants/incident-queue.constants';
import { INCIDENT_METRICS } from '../../incidents/constants/incident-tokens.constants';
import { IncidentMetric } from '../../incidents/enums/incident-metric.enum';
import type { IncidentStoredMessage } from '../../incidents/types/incident-event.types';
import type {
  IncidentMetricsPort,
  IncidentQueuePort,
} from '../../incidents/types/incident-ports.types';

@Injectable()
export class IncidentQueueService implements IncidentQueuePort {
  private readonly logger = new Logger(IncidentQueueService.name);

  constructor(
    private readonly rabbit: RabbitMQService,
    @Inject(INCIDENT_METRICS) private readonly metrics: IncidentMetricsPort,
  ) {}

  /** Broker-confirmed, in messages of at most one batch. The rows are the truth: the sweeper repeats a lost message. */
  async announceStored(eventIds: readonly string[]): Promise<void> {
    this.logger.debug(`announceStored: events=${String(eventIds.length)}`);
    try {
      for (let start = 0; start < eventIds.length; start += INCIDENT_BATCH_CEILING) {
        const message: IncidentStoredMessage = {
          eventIds: eventIds.slice(start, start + INCIDENT_BATCH_CEILING),
        };
        await this.rabbit.publishConfirmed(INCIDENT_EVENTS_STORED_PATTERN, message);
      }
    } catch {
      this.metrics.increment(IncidentMetric.QUEUE_PUBLISH_FAILED);
      this.logger.warn('announceStored: publish failed; the sweeper will queue the events again');
    }
  }
}
