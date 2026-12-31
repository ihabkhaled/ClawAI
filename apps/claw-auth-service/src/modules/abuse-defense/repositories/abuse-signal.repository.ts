import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ADMIN_SIGNAL_LIMIT } from '../constants/abuse-defense.constants';
import type { AbuseSignalCode } from '../enums/abuse-signal-code.enum';
import type { AbuseSignalRow } from '../types/abuse-defense.types';

/** One row per (account, code, minute). Pure data access: what a count means is the service's decision. */
@Injectable()
export class AbuseSignalRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Stores the minute's bucket with the window count at that moment. `count` is SET, not added:
   * the Redis window is the running total, this row is a periodic snapshot of it.
   */
  async upsertBucket(input: {
    userId: string;
    code: AbuseSignalCode;
    source: string;
    count: number;
    counted: boolean;
    bucketStart: Date;
  }): Promise<void> {
    const { userId, code, source, count, counted, bucketStart } = input;
    await this.prisma.orm.public.AbuseSignal.upsert({
      create: { userId, code, source, count, counted, bucketStart },
      update: { count, source },
      conflictOn: ['userId', 'code', 'bucketStart'],
    });
  }

  async listRecent(userId: string, limit = ADMIN_SIGNAL_LIMIT): Promise<AbuseSignalRow[]> {
    return this.prisma.orm.public.AbuseSignal.where({ userId })
      .select('code', 'source', 'count', 'counted', 'bucketStart')
      .orderBy((signal) => signal.bucketStart.desc())
      .limit(limit)
      .all();
  }

  /**
   * Deletes up to `limit` buckets created before `cutoff`, oldest first, and returns how many went.
   * `deleteMany` has no LIMIT, so the ids are read first (through the `created_at` index) and
   * deleted by id: every call is one bounded statement, never a table-wide delete. `created_at`
   * is within a minute of `bucket_start`, which has no index of its own.
   */
  async deleteOlderThan(cutoff: Date, limit: number): Promise<number> {
    const stale = await this.prisma.orm.public.AbuseSignal.where((signal) =>
      signal.createdAt.lt(cutoff),
    )
      .select('id')
      .orderBy((signal) => signal.createdAt.asc())
      .limit(limit)
      .all();
    if (stale.length === 0) {
      return 0;
    }
    const result = await this.prisma.orm.public.AbuseSignal.where((signal) =>
      signal.id.in(stale.map((row) => row.id)),
    ).deleteAndCount();
    return result;
  }

  /** Every event of one code ever stored for the account (bucket counts added up). */
  async totalFor(userId: string, code: AbuseSignalCode): Promise<number> {
    const result = await this.prisma.orm.public.AbuseSignal.where({ userId, code }).aggregate(
      (agg) => ({ sumCount: agg.sum('count') }),
    );
    return result.sumCount ?? 0;
  }
}
