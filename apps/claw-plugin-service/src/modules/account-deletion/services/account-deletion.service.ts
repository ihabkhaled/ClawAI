import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import {
  DELETED_ACCOUNT_PLACEHOLDER_PREFIX,
  INVOCATION_PURGE_BATCH,
  INVOCATION_PURGE_MAX_BATCHES,
} from '../constants/account-deletion.constants';
import { AccountDeletionRepository } from '../repositories/account-deletion.repository';
import { userDeletedEventSchema } from '../schemas/user-deleted-event.schema';

@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(private readonly repository: AccountDeletionRepository) {}

  /** Deletes the user's plugin data. The same event arrives again at +1 h and +24 h (`round`); a repeat finds nothing and costs one empty query per table. The log carries the event id and counts, never the account id. */
  async handle(rawEvent: unknown): Promise<void> {
    const parsed = userDeletedEventSchema.safeParse(rawEvent);
    if (!parsed.success) throw new Error('Invalid user deletion event');
    const { userId } = parsed.data;
    const audit = await this.repository.deleteInvocationsInBatches(
      userId,
      INVOCATION_PURGE_BATCH,
      INVOCATION_PURGE_MAX_BATCHES,
    );
    if (!audit.complete) throw new Error('Invocation audit not fully deleted');
    const counts = await this.repository.deleteAllForUser(userId);
    await this.repository.anonymiseAdminReferences(
      userId,
      `${DELETED_ACCOUNT_PLACEHOLDER_PREFIX}${randomUUID()}`,
    );
    this.logger.log(
      `handle: event=${parsed.data.eventId} installs=${String(counts.installs)} credentials=${String(counts.credentials)} consents=${String(counts.consents)} invocations=${String(counts.invocations + audit.removed)} servers=${String(counts.servers)}`,
    );
  }
}
