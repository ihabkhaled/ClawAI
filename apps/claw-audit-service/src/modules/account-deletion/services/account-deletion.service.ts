import { Injectable, Logger } from '@nestjs/common';

import {
  ACCOUNT_DELETION_BATCH_SIZE,
  ACCOUNT_DELETION_MAX_ITERATIONS,
} from '../constants/account-deletion.constants';
import { AccountDeletionRepository } from '../repositories/account-deletion.repository';
import { userDeletedEventSchema } from '../schemas/user-deleted-event.schema';
import type { AccountDeletionCounts } from '../types/account-deletion.types';
import { deletedUserPlaceholder } from '../utilities/deleted-user-placeholder.utility';

@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(private readonly repository: AccountDeletionRepository) {}

  /**
   * Deletes the user's feedback tickets and anonymises the audit trail and usage ledger: rows stay,
   * the person does not. The event arrives again later with the same event id, so a run with nothing
   * left must succeed and the placeholder must be the same each time. Any failure throws and the
   * broker retries. The log carries the event id and counts, never the account id.
   */
  async handle(rawEvent: unknown): Promise<AccountDeletionCounts> {
    const parsed = userDeletedEventSchema.safeParse(rawEvent);
    if (!parsed.success) throw new Error('Invalid user deletion event');
    const { userId, eventId } = parsed.data;
    const placeholder = deletedUserPlaceholder(eventId);

    const counts: AccountDeletionCounts = {
      feedbackTicketsDeleted: await this.drain((take) =>
        this.repository.deleteFeedbackBatch(userId, take),
      ),
      feedbackStaffEntriesAnonymised: await this.drain((take) =>
        this.repository.anonymiseStaffFeedbackBatch(userId, placeholder, take),
      ),
      auditRowsAnonymised: await this.drain((take) =>
        this.repository.anonymiseAuditBatch(userId, placeholder, take),
      ),
      usageRowsAnonymised: await this.drain((take) =>
        this.repository.anonymiseUsageBatch(userId, placeholder, take),
      ),
    };
    this.logger.log(
      `handle: event=${eventId} tickets=${String(counts.feedbackTicketsDeleted)} staff=${String(counts.feedbackStaffEntriesAnonymised)} audit=${String(counts.auditRowsAnonymised)} usage=${String(counts.usageRowsAnonymised)}`,
    );
    return counts;
  }

  /** Runs one bounded batch step until it comes back short. Hitting the cap fails the whole event. */
  private async drain(step: (take: number) => Promise<number>): Promise<number> {
    let total = 0;
    for (let iteration = 0; iteration < ACCOUNT_DELETION_MAX_ITERATIONS; iteration += 1) {
      const handled = await step(ACCOUNT_DELETION_BATCH_SIZE);
      total += handled;
      if (handled < ACCOUNT_DELETION_BATCH_SIZE) return total;
    }
    throw new Error('Account deletion batch limit reached');
  }
}
