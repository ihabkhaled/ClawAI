import { Module } from '@nestjs/common';

import { WorkspaceModule } from '../workspace/workspace.module';
import { AccountDeletionConsumer } from './consumers/account-deletion.consumer';
import { ConnectorGrantRevokerManager } from './managers/connector-grant-revoker.manager';
import { AccountDeletionRepository } from './repositories/account-deletion.repository';
import { AccountDeletionService } from './services/account-deletion.service';

@Module({
  imports: [WorkspaceModule],
  providers: [
    AccountDeletionConsumer,
    AccountDeletionRepository,
    AccountDeletionService,
    ConnectorGrantRevokerManager,
  ],
})
export class AccountDeletionModule {}
