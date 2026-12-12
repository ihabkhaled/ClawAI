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
    const inserted = await this.prisma.threadDeletedAccount.createMany({
      data: [{ accountHash: this.accountHash(userId), eventId, deletedAt }],
      skipDuplicates: true,
    });
    const complete = await this.eraseJobs(userId);
    return { firstTime: inserted.count > 0, complete };
  }

  /** Bounded batches by id; false when jobs are left after the cap. */
  private async eraseJobs(userId: string): Promise<boolean> {
    for (let batch = 0; batch < GENERATION_PURGE_MAX_BATCHES; batch += 1) {
      const jobs = await this.prisma.threadGenerationJob.findMany({
        where: { ownerId: userId },
        select: { id: true },
        take: GENERATION_PURGE_BATCH,
      });
      if (jobs.length === 0) return true;
      await this.prisma.threadGenerationJob.deleteMany({
        where: { ownerId: userId, id: { in: jobs.map((job) => job.id) } },
      });
    }
    return false;
  }

  async isDeleted(userId: string): Promise<boolean> {
    const tombstone = await this.prisma.threadDeletedAccount.findUnique({
      where: { accountHash: this.accountHash(userId) },
      select: { accountHash: true },
    });
    return tombstone !== null;
  }

  private accountHash(userId: string): string {
    return createHash('sha256').update(userId).digest('hex');
  }
}
