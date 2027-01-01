import { and, or } from '@prisma/orm-postgres/orm-client';
import { withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { HighlightClipEditStatus, HighlightJobStatus } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import { highlightLiveResultsCondition } from '../../contracts/utilities/highlight-result-retention.utility';
import { HIGHLIGHT_CLIP_EDIT_LEASE_MS } from '../constants/highlight-clip-edit.constants';
import {
  HIGHLIGHT_GONE_CLIP_STATUSES,
  HIGHLIGHT_RENDER_CLIP_FIELDS,
} from '../constants/highlight-render-query.constants';
import type { HighlightClaimedEdit, HighlightEditTarget } from '../types/highlight-clip-edit.types';

/**
 * The worker's queue of re-cuts. A claim bumps `generation`, and every later write names it, so a
 * worker that lost its lease can write nothing.
 */
@Injectable()
export class HighlightClipEditQueueRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The oldest queued re-cut, or one whose worker is gone; null when there is none to take. */
  async claimNext(now: Date): Promise<HighlightClaimedEdit | null> {
    const next = await this.prisma.orm.public.HighlightClipEdit.where((edit) =>
      or(
        edit.status.eq(HighlightClipEditStatus.QUEUED),
        and(edit.status.eq(HighlightClipEditStatus.RENDERING), edit.leaseExpiresAt.lt(now)),
      ),
    )
      .orderBy((edit) => edit.createdAt.asc())
      .first();
    if (next === null) return null;
    const claim = {
      status: HighlightClipEditStatus.RENDERING,
      generation: next.generation + 1,
      attempts: next.attempts + 1,
      leaseExpiresAt: this.leaseFrom(now),
    };
    const taken = await this.prisma.orm.public.HighlightClipEdit.where({
      id: next.id,
      status: next.status,
      generation: next.generation,
      leaseExpiresAt: next.leaseExpiresAt,
    }).updateAndCount(claim);
    return taken === 1 ? { ...next, ...claim } : null;
  }

  /** False when the claim was lost. */
  async renew(edit: HighlightClaimedEdit, now: Date): Promise<boolean> {
    const result = await this.prisma.orm.public.HighlightClipEdit.where(
      this.held(edit),
    ).updateAndCount({ leaseExpiresAt: this.leaseFrom(now) });
    return result === 1;
  }

  /** Back to the queue, for another try. */
  async release(edit: HighlightClaimedEdit): Promise<void> {
    await this.prisma.orm.public.HighlightClipEdit.where(this.held(edit)).updateAndCount({
      status: HighlightClipEditStatus.QUEUED,
      leaseExpiresAt: null,
    });
  }

  async fail(edit: HighlightClaimedEdit, errorCode: string): Promise<void> {
    await this.prisma.orm.public.HighlightClipEdit.where(this.held(edit)).updateAndCount({
      status: HighlightClipEditStatus.FAILED,
      errorCode,
      activeKey: null,
      leaseExpiresAt: null,
    });
  }

  /** The clip, when it can still be re-cut: not removed, its job ended well and its results live. */
  async findTarget(edit: HighlightClaimedEdit, now: Date): Promise<HighlightEditTarget | null> {
    const live = highlightLiveResultsCondition(now);
    const clip = await this.prisma.orm.public.HighlightClip.where({
      id: edit.clipId,
      jobId: edit.jobId,
    })
      .where((row) =>
        and(
          row.status.notIn([...HIGHLIGHT_GONE_CLIP_STATUSES]),
          row.job.some((job) =>
            and(
              job.status.in([HighlightJobStatus.COMPLETED, HighlightJobStatus.COMPLETED_PARTIAL]),
              live(job),
            ),
          ),
        ),
      )
      .select(...HIGHLIGHT_RENDER_CLIP_FIELDS)
      .include('job', (job) =>
        job.select(
          'userId',
          'status',
          'durationMs',
          'outputLanguage',
          'policyVersion',
          'planSlug',
          'clipsExpireAt',
          'resultsWipedAt',
        ),
      )
      .first();
    return clip === null ? null : withRelation(clip, 'job');
  }

  /** The fence of the write that records the result: false when the claim was lost. */
  async markReady(tx: FencedTx, edit: HighlightClaimedEdit): Promise<boolean> {
    const result = await tx.orm.public.HighlightClipEdit.where(this.held(edit)).updateAndCount({
      status: HighlightClipEditStatus.READY,
      errorCode: null,
      activeKey: null,
      leaseExpiresAt: null,
    });
    return result === 1;
  }

  transaction<T>(work: (tx: FencedTx) => Promise<T>): Promise<T> {
    return this.prisma.transaction(work);
  }

  private held(edit: HighlightClaimedEdit): {
    id: string;
    generation: number;
    status: HighlightClipEditStatus;
  } {
    return { id: edit.id, generation: edit.generation, status: HighlightClipEditStatus.RENDERING };
  }

  private leaseFrom(now: Date): Date {
    return new Date(now.getTime() + HIGHLIGHT_CLIP_EDIT_LEASE_MS);
  }
}
