import { Injectable, Logger } from '@nestjs/common';

import { AccountDeletionRepository } from '../repositories/account-deletion.repository';
import { userDeletedEventSchema } from '../schemas/user-deleted-event.schema';

@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(private readonly repository: AccountDeletionRepository) {}

  /**
   * Deletes the user's generated images, videos, audio and video projects. Throws on a bad event, a repository
   * failure or an unfinished purge, so the broker retries. The log carries the event id and
   * counts, never the account id.
   */
  async handle(rawEvent: unknown): Promise<void> {
    const parsed = userDeletedEventSchema.safeParse(rawEvent);
    if (!parsed.success) throw new Error('Invalid user deletion event');
    const counts = await this.repository.deleteAllForUser(parsed.data.userId);
    this.logger.log(
      `handle: event=${parsed.data.eventId} round=${String(parsed.data.round ?? 0)} images=${String(counts.images.removed)} videos=${String(counts.videos.removed)} audios=${String(counts.audios.removed)} videoProjects=${String(counts.videoProjects.removed)}`,
    );
    if (
      counts.images.exhausted ||
      counts.videos.exhausted ||
      counts.audios.exhausted ||
      counts.videoProjects.exhausted
    ) {
      throw new Error('Account deletion incomplete: batch cap reached');
    }
  }
}
