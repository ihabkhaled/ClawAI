import { Injectable } from '@nestjs/common';

import { HighlightClipEditStatus, HighlightJobStatus } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import { highlightLiveResultsWhere } from '../../contracts/utilities/highlight-result-retention.utility';
import { HIGHLIGHT_CLIP_EDIT_LEASE_MS } from '../constants/highlight-clip-edit.constants';
import {
  HIGHLIGHT_GONE_CLIP_STATUSES,
  HIGHLIGHT_RENDER_CLIP_SELECT,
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
    const next = await this.prisma.highlightClipEdit.findFirst({
      where: {
        OR: [
          { status: HighlightClipEditStatus.QUEUED },
          { status: HighlightClipEditStatus.RENDERING, leaseExpiresAt: { lt: now } },
        ],
      },
      orderBy: { createdAt: 'asc' },
    });
    if (next === null) return null;
    const claim = {
      status: HighlightClipEditStatus.RENDERING,
      generation: next.generation + 1,
      attempts: next.attempts + 1,
      leaseExpiresAt: this.leaseFrom(now),
    };
    const taken = await this.prisma.highlightClipEdit.updateMany({
      where: {
        id: next.id,
        status: next.status,
        generation: next.generation,
        leaseExpiresAt: next.leaseExpiresAt,
      },
      data: claim,
    });
    return taken.count === 1 ? { ...next, ...claim } : null;
  }

  /** False when the claim was lost. */
  async renew(edit: HighlightClaimedEdit, now: Date): Promise<boolean> {
    const result = await this.prisma.highlightClipEdit.updateMany({
      where: this.held(edit),
      data: { leaseExpiresAt: this.leaseFrom(now) },
    });
    return result.count === 1;
  }

  /** Back to the queue, for another try. */
  async release(edit: HighlightClaimedEdit): Promise<void> {
    await this.prisma.highlightClipEdit.updateMany({
      where: this.held(edit),
      data: { status: HighlightClipEditStatus.QUEUED, leaseExpiresAt: null },
    });
  }

  async fail(edit: HighlightClaimedEdit, errorCode: string): Promise<void> {
    await this.prisma.highlightClipEdit.updateMany({
      where: this.held(edit),
      data: {
        status: HighlightClipEditStatus.FAILED,
        errorCode,
        activeKey: null,
        leaseExpiresAt: null,
      },
    });
  }

  /** The clip, when it can still be re-cut: not removed, its job ended well and its results live. */
  findTarget(edit: HighlightClaimedEdit, now: Date): Promise<HighlightEditTarget | null> {
    return this.prisma.highlightClip.findFirst({
      where: {
        id: edit.clipId,
        jobId: edit.jobId,
        status: { notIn: [...HIGHLIGHT_GONE_CLIP_STATUSES] },
        job: {
          status: { in: [HighlightJobStatus.COMPLETED, HighlightJobStatus.COMPLETED_PARTIAL] },
          ...highlightLiveResultsWhere(now),
        },
      },
      select: {
        ...HIGHLIGHT_RENDER_CLIP_SELECT,
        job: {
          select: {
            userId: true,
            status: true,
            durationMs: true,
            outputLanguage: true,
            policyVersion: true,
            planSlug: true,
            clipsExpireAt: true,
            resultsWipedAt: true,
          },
        },
      },
    });
  }

  /** The fence of the write that records the result: false when the claim was lost. */
  async markReady(tx: FencedTx, edit: HighlightClaimedEdit): Promise<boolean> {
    const result = await tx.highlightClipEdit.updateMany({
      where: this.held(edit),
      data: {
        status: HighlightClipEditStatus.READY,
        errorCode: null,
        activeKey: null,
        leaseExpiresAt: null,
      },
    });
    return result.count === 1;
  }

  transaction<T>(work: (tx: FencedTx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work);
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
