import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_TERMINAL_JOB_STATUSES } from '../constants/highlight-job.constants';
import type { HighlightPendingFinishedJob } from '../types/highlight-outbox.types';

/** The pending marker the engine sets with a terminal status. */
@Injectable()
export class HighlightOutboxRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Only ended jobs: a job being deleted never announces anything. A future marker waits. */
  async findDue(now: Date, take: number): Promise<HighlightPendingFinishedJob[]> {
    return this.prisma.orm.public.HighlightJob.where((job) =>
      and(job.finishedEventPendingAt.lte(now), job.status.in([...HIGHLIGHT_TERMINAL_JOB_STATUSES])),
    )
      .select(
        'id',
        'userId',
        'status',
        'clipCount',
        'autoUpload',
        'startedAt',
        'finishedAt',
        'finishedEventPendingAt',
        'clipsExpireAt',
        'resultsWipedAt',
        'failureCode',
        'failureReasons',
        'planSlug',
      )
      .include('clips', (clips) => clips.select('status'))
      .orderBy((job) => job.finishedEventPendingAt.asc())
      .limit(take)
      .all();
  }

  /** Conditional on the marker that was read, so a newer one is never cleared. */
  async moveMarker(jobId: string, from: Date, to: Date | null): Promise<void> {
    await this.prisma.orm.public.HighlightJob.where({
      id: jobId,
      finishedEventPendingAt: from,
    }).updateAndCount({ finishedEventPendingAt: to });
  }
}
