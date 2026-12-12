import { Injectable, Logger } from '@nestjs/common';

import {
  ACCOUNT_DELETION_BATCH_SIZE,
  ACCOUNT_DELETION_MAX_ITERATIONS,
} from '../constants/account-deletion.constants';
import { AccountDeletionRepository } from '../repositories/account-deletion.repository';
import { userDeletedEventSchema } from '../schemas/user-deleted-event.schema';

@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(private readonly repository: AccountDeletionRepository) {}

  /**
   * Strips the user id from the server log lines in bounded batches. The event arrives again later,
   * so a run with nothing left must succeed. Any failure throws and the broker retries. The log
   * carries the event id and the count, never the account id.
   */
  async handle(rawEvent: unknown): Promise<number> {
    const parsed = userDeletedEventSchema.safeParse(rawEvent);
    if (!parsed.success) throw new Error('Invalid user deletion event');
    const { userId, eventId } = parsed.data;

    let stripped = 0;
    for (let iteration = 0; iteration < ACCOUNT_DELETION_MAX_ITERATIONS; iteration += 1) {
      const handled = await this.repository.stripUserIdBatch(userId, ACCOUNT_DELETION_BATCH_SIZE);
      stripped += handled;
      if (handled < ACCOUNT_DELETION_BATCH_SIZE) {
        this.logger.log(`handle: event=${eventId} lines=${String(stripped)}`);
        return stripped;
      }
    }
    throw new Error('Account deletion batch limit reached');
  }
}
