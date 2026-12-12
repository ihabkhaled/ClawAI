import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { AuditLog, AuditLogSchema } from '../audits/schemas/audit-log.schema';
import { UsageLedger, UsageLedgerSchema } from '../audits/schemas/usage-ledger.schema';
import { FeedbackTicket, FeedbackTicketSchema } from '../feedback/schemas/feedback-ticket.schema';
import { AccountDeletionConsumer } from './consumers/account-deletion.consumer';
import { AccountDeletionRepository } from './repositories/account-deletion.repository';
import { AccountDeletionService } from './services/account-deletion.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AuditLog.name, schema: AuditLogSchema },
      { name: UsageLedger.name, schema: UsageLedgerSchema },
      { name: FeedbackTicket.name, schema: FeedbackTicketSchema },
    ]),
  ],
  providers: [AccountDeletionConsumer, AccountDeletionRepository, AccountDeletionService],
})
export class AccountDeletionModule {}
