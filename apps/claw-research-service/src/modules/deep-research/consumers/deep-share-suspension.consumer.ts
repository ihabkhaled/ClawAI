import { Injectable, type OnModuleInit } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';

import { currentRoleRunsApiLoops } from '../../../common/utilities/research-role.utility';
import { userSuspendedEventSchema } from '../schemas/deep-share-suspension.schema';
import { DeepShareService } from '../services/deep-share.service';

/** A suspended account's public links are removed. Reactivating it does not bring them back. */
@Injectable()
export class DeepShareSuspensionConsumer implements OnModuleInit {
  constructor(
    private readonly rabbit: RabbitMQService,
    private readonly shares: DeepShareService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!currentRoleRunsApiLoops()) {
      return;
    }
    await this.rabbit.subscribe(EventPattern.USER_DEACTIVATED, async (event) => {
      const parsed = userSuspendedEventSchema.safeParse(event);
      if (parsed.success) {
        await this.shares.stopAllOf(parsed.data.userId);
      }
    });
  }
}
