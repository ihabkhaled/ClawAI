import { Injectable, Logger } from '@nestjs/common';

import { AccountDeletionRepository } from '../repositories/account-deletion.repository';
import { userDeletedEventSchema } from '../schemas/user-deleted-event.schema';

@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(private readonly repository: AccountDeletionRepository) {}

  /**
   * Removes a deleted administrator from the provider definitions they authored. The event arrives
   * again later, so a run with nothing left must succeed. Any failure throws and the broker retries.
   * The log carries the event id and the count, never the account id.
   */
  async handle(rawEvent: unknown): Promise<number> {
    const parsed = userDeletedEventSchema.safeParse(rawEvent);
    if (!parsed.success) throw new Error('Invalid user deletion event');
    const detached = await this.repository.detachProviderDefinitionAuthor(parsed.data.userId);
    this.logger.log(`handle: event=${parsed.data.eventId} definitions=${String(detached)}`);
    return detached;
  }
}
