import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';

import { type PluginEventPattern } from '../../../common/enums/plugin-event-pattern.enum';
import { type PluginEventPayloads } from '../types/plugin-events.types';

/**
 * Publishes the plugin events. Best effort: the user's action has already happened, so a bus that is
 * down is logged and never turns it into an error.
 */
@Injectable()
export class PluginEventsManager {
  private readonly logger = new Logger(PluginEventsManager.name);

  constructor(private readonly rabbitMQ: RabbitMQService) {}

  async publish<K extends PluginEventPattern>(
    pattern: K,
    payload: PluginEventPayloads[K],
  ): Promise<void> {
    try {
      await this.rabbitMQ.publish(pattern, {
        eventId: randomUUID(),
        occurredAt: new Date().toISOString(),
        ...payload,
      });
    } catch {
      this.logger.warn(`publish: ${pattern} was not published`);
    }
  }
}
