import { Injectable } from '@nestjs/common';

import { type HighlightJobRefund, LiveOwedOutcome } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { HighlightRefundProgress } from '../types/highlight-refund.types';

/** `highlight_job_refunds`. The database writes a row when a job fails with no clip; this settles it. */
@Injectable()
export class HighlightRefundRepository {
  constructor(private readonly prisma: PrismaService) {}

  findDue(now: Date, take: number): Promise<HighlightJobRefund[]> {
    return this.prisma.highlightJobRefund.findMany({
      where: { completedAt: null, nextAttemptAt: { lte: now } },
      orderBy: { nextAttemptAt: 'asc' },
      take,
    });
  }

  /** Books one attempt and its next retry time. One caller wins, across replicas. */
  async claim(row: HighlightJobRefund, retryAt: Date): Promise<boolean> {
    const claimed = await this.prisma.highlightJobRefund.updateMany({
      where: { jobId: row.jobId, completedAt: null, nextAttemptAt: row.nextAttemptAt },
      data: { nextAttemptAt: retryAt, attempts: { increment: 1 } },
    });
    return claimed.count === 1;
  }

  /** Whatever the job still owed is not collected any more: it delivered nothing. */
  async cancelOwed(chargeKeys: readonly string[]): Promise<void> {
    await this.prisma.liveOwedCharge.updateMany({
      where: { chargeKey: { in: [...chargeKeys] }, settledAt: null },
      data: { settledAt: new Date(), outcome: LiveOwedOutcome.NOTHING_DUE },
    });
  }

  async save(jobId: string, progress: HighlightRefundProgress): Promise<void> {
    await this.prisma.highlightJobRefund.updateMany({
      where: { jobId, completedAt: null },
      data: progress,
    });
  }
}
