import { Module } from '@nestjs/common';

import { GatewaysModule } from '../gateways/gateways.module';
import { AccountDeletionConsumer } from './consumers/account-deletion.consumer';
import { GatewaySubscriptionCancelManager } from './managers/gateway-subscription-cancel.manager';
import { AccountDeletionRepository } from './repositories/account-deletion.repository';
import { AccountDeletionService } from './services/account-deletion.service';

@Module({
  imports: [GatewaysModule],
  providers: [
    AccountDeletionConsumer,
    AccountDeletionRepository,
    AccountDeletionService,
    GatewaySubscriptionCancelManager,
  ],
})
export class AccountDeletionModule {}
