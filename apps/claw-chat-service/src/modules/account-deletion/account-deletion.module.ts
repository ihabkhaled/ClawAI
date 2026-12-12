import { Module } from '@nestjs/common';

import { ShareAssetAdapter } from '../chat-shares/adapters/share-asset.adapter';
import { AccountDeletionConsumer } from './consumers/account-deletion.consumer';
import { AccountDeletionCacheStore } from './repositories/account-deletion-cache.store';
import { AccountDeletionRepository } from './repositories/account-deletion.repository';
import { AccountDeletionService } from './services/account-deletion.service';

@Module({
  providers: [
    AccountDeletionConsumer,
    AccountDeletionRepository,
    AccountDeletionCacheStore,
    AccountDeletionService,
    ShareAssetAdapter,
  ],
})
export class AccountDeletionModule {}
