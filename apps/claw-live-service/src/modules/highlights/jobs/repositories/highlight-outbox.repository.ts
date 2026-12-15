import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_TERMINAL_JOB_STATUSES } from '../constants/highlight-job.constants';
import type { HighlightPendingFinishedJob } from '../types/highlight-outbox.types';

/** The pending marker the engine sets with a terminal status. */
@Injectable()
export class HighlightOutboxRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Only ended jobs: a job being deleted never announces anything. A future marker waits. */
  findDue(now: Date, take: number): Promise<HighlightPendingFinishedJob[]> {
    return this.prisma.highlightJob.findMany({
      where: {
        finishedEventPendingAt: { lte: now },
        status: { in: [...HIGHLIGHT_TERMINAL_JOB_STATUSES] },
      },
      orderBy: { finishedEventPendingAt: 'asc' },
      take,
      select: {
        id: true,
        userId: true,
        status: true,
        clipCount: true,
        autoUpload: true,
        startedAt: true,
        finishedAt: true,
        finishedEventPendingAt: true,
        clipsExpireAt: true,
        resultsWipedAt: true,
        clips: { select: { status: true } },
        failureCode: true,
        failureReasons: true,
        planSlug: true,
      },
    });
  }

  /** Conditional on the marker that was read, so a newer one is never cleared. */
  async moveMarker(jobId: string, from: Date, to: Date | null): Promise<void> {
    await this.prisma.highlightJob.updateMany({
      where: { id: jobId, finishedEventPendingAt: from },
      data: { finishedEventPendingAt: to },
    });
  }
}
