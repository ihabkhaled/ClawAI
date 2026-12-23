import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';

import { IncidentOwnDataService } from '../services/incident-own-data.service';

@Injectable()
export class IncidentAccountDeletionConsumer implements OnModuleInit {
  private readonly logger = new Logger(IncidentAccountDeletionConsumer.name);

  constructor(
    private readonly rabbit: RabbitMQService,
    private readonly ownData: IncidentOwnDataService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.rabbit.subscribe(EventPattern.USER_DELETED, async (event) => {
      try {
        await this.ownData.eraseAccount(event);
      } catch (error) {
        this.logger.error(
          `onUserDeleted: failed (${error instanceof Error ? error.name : 'unknown'})`,
        );
        throw new Error('Incident account deletion failed');
      }
    });
  }
}
