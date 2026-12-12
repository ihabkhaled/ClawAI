import { Module } from '@nestjs/common';

import { RevocationCacheService } from '../agent/services/revocation-cache.service';
import { AccountDeletionConsumer } from './consumers/account-deletion.consumer';
import { AccountDeletionCacheRepository } from './repositories/account-deletion-cache.repository';
import { AccountDeletionRepository } from './repositories/account-deletion.repository';
import { OrganizationHandoverRepository } from './repositories/organization-handover.repository';
import { AccountDeletionService } from './services/account-deletion.service';

@Module({
  providers: [
    AccountDeletionConsumer,
    AccountDeletionRepository,
    AccountDeletionCacheRepository,
    OrganizationHandoverRepository,
    AccountDeletionService,
    RevocationCacheService,
  ],
})
export class AccountDeletionModule {}
