import { Injectable, Logger } from '@nestjs/common';
import { AccountPurgeManager } from '../managers/account-purge.manager';
import { PendingDeletionManager } from '../managers/pending-deletion.manager';
import { DeletedAccountsRepository } from '../repositories/deleted-accounts.repository';
import {
  type UserDeletedEvent,
  userDeletedEventSchema,
} from '../schemas/user-deleted-event.schema';

@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    private readonly deletedAccounts: DeletedAccountsRepository,
    private readonly purge: AccountPurgeManager,
    private readonly pending: PendingDeletionManager,
  ) {}

  /**
   * Keeps the deletion before the message is acknowledged: in the database, or on disk while the
   * database refuses. The removal is the purge, retried from that record, not by the broker.
   */
  async handle(rawEvent: unknown): Promise<void> {
    const parsed = userDeletedEventSchema.safeParse(rawEvent);
    if (!parsed.success) throw new Error('Invalid user deletion event');
    const outcome = await this.keep(parsed.data);
    this.logger.log(`handle: event=${parsed.data.eventId} outcome=${outcome}`);
    void this.purge.runDue();
  }

  private async keep(event: UserDeletedEvent): Promise<string> {
    try {
      return (await this.deletedAccounts.record(event)) ? 'applied' : 'duplicate';
    } catch (error: unknown) {
      const name = error instanceof Error ? error.name : 'unknown';
      this.logger.error(`keep: event=${event.eventId} not recorded (${name}), keeping it on disk`);
      this.pending.keep(event);
      return 'deferred';
    }
  }
}
