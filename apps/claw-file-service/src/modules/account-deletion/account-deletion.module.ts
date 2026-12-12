import { Module } from '@nestjs/common';
import { ArtifactsModule } from '../artifacts/artifacts.module';
import { FilesModule } from '../files/files.module';
import { AccountExistenceClient } from './clients/account-existence.client';
import { AccountDeletionConsumer } from './consumers/account-deletion.consumer';
import { AccountPurgeManager } from './managers/account-purge.manager';
import { OrphanOwnerSweeperManager } from './managers/orphan-owner-sweeper.manager';
import { PendingDeletionManager } from './managers/pending-deletion.manager';
import { DeletedAccountsRepository } from './repositories/deleted-accounts.repository';
import { AccountDeletionService } from './services/account-deletion.service';

/** ADR-266 — deleting an account removes its files. Consumes `user.deleted`. */
@Module({
  imports: [FilesModule, ArtifactsModule],
  providers: [
    AccountDeletionConsumer,
    AccountDeletionService,
    AccountPurgeManager,
    OrphanOwnerSweeperManager,
    DeletedAccountsRepository,
    AccountExistenceClient,
    PendingDeletionManager,
  ],
})
export class AccountDeletionModule {}
