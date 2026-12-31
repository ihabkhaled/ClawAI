import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';
import { ACCOUNT_WRITE_TRANSACTION_OPTIONS } from '../../../common/constants/account-write.constants';
import {
  accountHash,
  lockAccountForDeletion,
} from '../../../common/utilities/account-lock.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type UserDeletedEvent } from '../schemas/user-deleted-event.schema';
import { type DueAccountPurge } from '../types/account-deletion.types';

@Injectable()
export class DeletedAccountsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Remembers the deletion. Waits for every write of that account already running, and from the
   * commit on no write can make anything for it. False when it was already known and nothing
   * needs doing. Auth publishes the same event again at +1h and +24h (`round` 1 and 2): one that
   * finds the deletion already completed opens it again for one more cheap pass (the id comes
   * back only until that pass completes); one that finds it still open changes nothing.
   */
  async record(event: UserDeletedEvent): Promise<boolean> {
    // An empty id would match nothing here, but it must never reach a `where: { userId }` delete.
    if (event.userId === '') {
      return false;
    }
    return this.prisma.transaction(async (transaction) => {
      await lockAccountForDeletion(transaction, event.userId);
      const hash = accountHash(event.userId);
      const count = await transaction.orm.public.DeletedAccount.createAndCount(
        [
          {
            accountHash: hash,
            userId: event.userId,
            eventId: event.eventId,
            deletedAt: new Date(event.deletedAt),
          },
        ],
        { onConflict: 'skip' },
      );
      if (count > 0 || (event.round ?? 0) === 0) {
        return count > 0;
      }
      const reopened = await transaction.orm.public.DeletedAccount.where({ accountHash: hash })
        .where((account) => account.purgedAt.isNotNull())
        .updateAndCount({
          userId: event.userId,
          purgedAt: null,
          attempts: 0,
          nextAttemptAt: new Date(),
        });
      return reopened > 0;
    }, ACCOUNT_WRITE_TRANSACTION_OPTIONS);
  }

  /** The deletions to work on now, oldest first. */
  async findDue(now: Date, limit: number): Promise<DueAccountPurge[]> {
    const rows = await this.prisma.orm.public.DeletedAccount.where({ purgedAt: null })
      .where((account) => and(account.userId.isNotNull(), account.nextAttemptAt.lte(now)))
      .orderBy((account) => account.nextAttemptAt.asc())
      .limit(limit)
      .all();
    return rows.flatMap((row) =>
      row.userId === null || row.userId === '' ? [] : [{ ...row, userId: row.userId }],
    );
  }

  async reschedule(hash: string, nextAttemptAt: Date, attempts: number): Promise<void> {
    await this.prisma.orm.public.DeletedAccount.where({ accountHash: hash }).updateAndCount({
      nextAttemptAt,
      attempts,
    });
  }

  /** The account was not deleted after all: forget the claim, so it can write again. */
  async discard(hash: string): Promise<void> {
    await this.prisma.orm.public.DeletedAccount.where({
      accountHash: hash,
      purgedAt: null,
    }).deleteAndCount();
  }

  /** Nothing is left: the user id goes, the hash stays so nothing can be made for it again. */
  async complete(hash: string, now: Date): Promise<void> {
    await this.prisma.orm.public.DeletedAccount.where({ accountHash: hash }).updateAndCount({
      purgedAt: now,
      userId: null,
    });
  }

  /**
   * An erased admin keeps no account id in the settings registry: the registry keeps the change, not the person
   * (the same end state as auth's ON DELETE SET NULL, ADR-293). Idempotent, and the history stays append-only
   * otherwise.
   */
  async anonymiseSettingsActor(userId: string): Promise<void> {
    // An empty id must never reach a `where`, so it can never match a row whose actor is already null.
    if (userId === '') {
      return;
    }
    await this.prisma.orm.public.TunableSettingHistory.where({
      actorUserId: userId,
    }).updateAndCount({ actorUserId: null });
    await this.prisma.orm.public.TunableSetting.where({ updatedByUserId: userId }).updateAndCount({
      updatedByUserId: null,
    });
  }
}
