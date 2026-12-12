import { Injectable, Logger } from '@nestjs/common';

import { AccountDeletionRepository } from '../repositories/account-deletion.repository';
import { userDeletedEventSchema } from '../schemas/user-deleted-event.schema';

@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(private readonly repository: AccountDeletionRepository) {}

  /**
   * Wipes the user's memory data. Auth re-sends the same event at +1h and +24h, so this is
   * idempotent and cheap when nothing is left. Any failure throws and the broker retries.
   * The log carries the event id and counts, never the account id.
   */
  async handle(rawEvent: unknown): Promise<void> {
    const parsed = userDeletedEventSchema.safeParse(rawEvent);
    if (!parsed.success) throw new Error('Invalid user deletion event');
    const counts = await this.repository.deleteAllForUser(parsed.data.userId);
    this.logger.log(
      `handle: event=${parsed.data.eventId} round=${String(parsed.data.round ?? 0)} memories=${String(counts.memories)} suggestions=${String(counts.suggestions)} usages=${String(counts.usages)} auditLogs=${String(counts.auditLogs)} preferences=${String(counts.preferences)} packs=${String(counts.packs)} packUsages=${String(counts.packUsages)} packAttachments=${String(counts.packAttachments)} embeddings=${String(counts.embeddings)}`,
    );
  }
}
