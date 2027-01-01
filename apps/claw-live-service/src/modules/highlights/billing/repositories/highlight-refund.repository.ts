import { Injectable } from '@nestjs/common';

import { type HighlightJobRefund, LiveOwedOutcome } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { HighlightRefundProgress } from '../types/highlight-refund.types';

/** `highlight_job_refunds`. The database writes a row when a job fails with no clip; this settles it. */
@Injectable()
export class HighlightRefundRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findDue(now: Date, take: number): Promise<HighlightJobRefund[]> {
    return this.prisma.orm.public.HighlightJobRefund.where({ completedAt: null })
      .where((refund) => refund.nextAttemptAt.lte(now))
      .orderBy((refund) => refund.nextAttemptAt.asc())
      .limit(take)
      .all();
  }

  /** Books one attempt and its next retry time. One caller wins, across replicas. */
  async claim(row: HighlightJobRefund, retryAt: Date): Promise<boolean> {
    const claimed = await this.prisma.orm.public.HighlightJobRefund.where({
      jobId: row.jobId,
      completedAt: null,
      nextAttemptAt: row.nextAttemptAt,
    }).updateAndCount((refund, { fns }) => ({
      nextAttemptAt: retryAt,
      attempts: fns.raw`${refund.attempts} + ${1}`.returns('pg/int4@1'),
    }));
    return claimed === 1;
  }

  /** Whatever the job still owed is not collected any more: it delivered nothing. */
  async cancelOwed(chargeKeys: readonly string[]): Promise<void> {
    await this.prisma.orm.public.LiveOwedCharge.where({ settledAt: null })
      .where((charge) => charge.chargeKey.in([...chargeKeys]))
      .updateAndCount({ settledAt: new Date(), outcome: LiveOwedOutcome.NOTHING_DUE });
  }

  async save(jobId: string, progress: HighlightRefundProgress): Promise<void> {
    await this.prisma.orm.public.HighlightJobRefund.where({
      jobId,
      completedAt: null,
    }).updateAndCount(progress);
  }
}
