import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

import { type AccountDeletionOutcome } from '../types/account-deletion.types';
import {
  GENERATION_PURGE_BATCH,
  GENERATION_PURGE_MAX_BATCHES,
} from '../constants/account-deletion.constants';

@Injectable()
export class AccountDeletionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Remembers the deletion (a digest only) and erases every generation job of the account, children
   * with it. It always erases: the same event arrives again at +1 h and +24 h (`round`) to catch a job
   * created by a request that was still in flight, and finding nothing costs one empty query. `firstTime` is true only the first time the deletion is recorded; `complete`
   * is false when jobs were left after the batch cap (the service fails the event then).
   */
  async applyDeletion(
    userId: string,
    eventId: string,
    deletedAt: Date,
  ): Promise<AccountDeletionOutcome> {
    const inserted = await this.prisma.orm.public.ThreadDeletedAccount.createAndCount(
      [{ accountHash: this.accountHash(userId), eventId, deletedAt }],
      { onConflict: 'skip' },
    );
    const complete = await this.eraseJobs(userId);
    return { firstTime: inserted > 0, complete };
  }

  /** Bounded batches by id; false when jobs are left after the cap. */
  private async eraseJobs(userId: string): Promise<boolean> {
    for (let batch = 0; batch < GENERATION_PURGE_MAX_BATCHES; batch += 1) {
      const jobs = await this.prisma.orm.public.ThreadGenerationJob.where({ ownerId: userId })
        .select('id')
        .limit(GENERATION_PURGE_BATCH)
        .all();
      if (jobs.length === 0) return true;
      await this.prisma.orm.public.ThreadGenerationJob.where({ ownerId: userId })
        .where((job) => job.id.in(jobs.map((found) => found.id)))
        .deleteAndCount();
    }
    return false;
  }

  async isDeleted(userId: string): Promise<boolean> {
    const tombstone = await this.prisma.orm.public.ThreadDeletedAccount.where({
      accountHash: this.accountHash(userId),
    })
      .select('accountHash')
      .first();
    return tombstone !== null;
  }

  private accountHash(userId: string): string {
    return createHash('sha256').update(userId).digest('hex');
  }
}
