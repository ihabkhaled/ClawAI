import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import {
  ACCOUNT_DELETION_BATCH_SIZE,
  ACCOUNT_DELETION_MAX_ITERATIONS,
  ACCOUNT_DELETION_PLACEHOLDER_PREFIX,
} from '../constants/account-deletion.constants';
import { AccountDeletionRepository } from '../repositories/account-deletion.repository';
import { userDeletedEventSchema } from '../schemas/user-deleted-event.schema';
import type { AccountDeletionCounts } from '../types/account-deletion.types';

@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(private readonly repository: AccountDeletionRepository) {}

  /**
   * Wipes the routing decisions that hold the user's prompt text, in bounded batches, then removes
   * the user's name from shared router configuration. The event arrives again later, so a run with
   * nothing left must succeed. Any failure throws and the broker retries. The log carries the event
   * id and counts, never the account id.
   */
  async handle(rawEvent: unknown): Promise<AccountDeletionCounts> {
    const parsed = userDeletedEventSchema.safeParse(rawEvent);
    if (!parsed.success) throw new Error('Invalid user deletion event');
    const { userId, eventId } = parsed.data;

    let decisions = 0;
    let finished = false;
    for (let iteration = 0; iteration < ACCOUNT_DELETION_MAX_ITERATIONS; iteration += 1) {
      const removed = await this.repository.deleteDecisionBatch(
        userId,
        ACCOUNT_DELETION_BATCH_SIZE,
      );
      decisions += removed;
      if (removed < ACCOUNT_DELETION_BATCH_SIZE) {
        finished = true;
        break;
      }
    }
    if (!finished) throw new Error('Account deletion batch limit reached');

    const configRowsDetached = await this.repository.detachUserReferences(
      userId,
      `${ACCOUNT_DELETION_PLACEHOLDER_PREFIX}${randomUUID()}`,
    );
    this.logger.log(
      `handle: event=${eventId} decisions=${String(decisions)} configRows=${String(configRowsDetached)}`,
    );
    return { decisions, configRowsDetached };
  }
}
