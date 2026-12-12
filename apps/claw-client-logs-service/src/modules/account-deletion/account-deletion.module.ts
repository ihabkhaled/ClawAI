import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { ClientLog, ClientLogSchema } from '../client-logs/schemas/client-log.schema';
import { AccountDeletionConsumer } from './consumers/account-deletion.consumer';
import { AccountDeletionRepository } from './repositories/account-deletion.repository';
import { AccountDeletionService } from './services/account-deletion.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: ClientLog.name, schema: ClientLogSchema }])],
  providers: [AccountDeletionConsumer, AccountDeletionRepository, AccountDeletionService],
})
export class AccountDeletionModule {}
