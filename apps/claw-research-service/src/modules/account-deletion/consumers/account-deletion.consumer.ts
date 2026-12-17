import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';

import { AccountDeletionService } from '../services/account-deletion.service';
import { currentRoleRunsApiLoops } from '../../../common/utilities/research-role.utility';

@Injectable()
export class AccountDeletionConsumer implements OnModuleInit {
  private readonly logger = new Logger(AccountDeletionConsumer.name);

  constructor(
    private readonly rabbit: RabbitMQService,
    private readonly accountDeletion: AccountDeletionService,
  ) {}

  async onModuleInit(): Promise<void> {
    // One consumer for the service: the API role holds it, the worker container does not.
    if (!currentRoleRunsApiLoops()) {
      return;
    }
    await this.rabbit.subscribe(EventPattern.USER_DELETED, async (event) => {
      try {
        await this.accountDeletion.handle(event);
      } catch {
        this.logger.error('onUserDeleted: processing failed');
        throw new Error('Account deletion processing failed');
      }
    });
  }
}
