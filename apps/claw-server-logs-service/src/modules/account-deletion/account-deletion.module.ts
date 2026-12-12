import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { ServerLog, ServerLogSchema } from '../server-logs/schemas/server-log.schema';
import { AccountDeletionConsumer } from './consumers/account-deletion.consumer';
import { AccountDeletionRepository } from './repositories/account-deletion.repository';
import { AccountDeletionService } from './services/account-deletion.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: ServerLog.name, schema: ServerLogSchema }])],
  providers: [AccountDeletionConsumer, AccountDeletionRepository, AccountDeletionService],
})
export class AccountDeletionModule {}
