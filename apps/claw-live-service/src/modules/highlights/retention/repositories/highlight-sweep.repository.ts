import { Injectable } from '@nestjs/common';

import {
  HighlightClipStatus,
  HighlightJobStatus,
  HighlightRenditionStatus,
  type Prisma,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  HIGHLIGHT_CLIP_ASSET_KINDS,
  HIGHLIGHT_TERMINAL_JOB_STATUSES,
  HIGHLIGHT_WORK_ASSET_KINDS,
} from '../../jobs/constants/highlight-job.constants';
import {
  HIGHLIGHT_EXPIRABLE_CLIP_STATUSES,
  HIGHLIGHT_PINNING_PUBLICATION_STATUSES,
  HIGHLIGHT_UPLOAD_PIN_MS,
} from '../constants/highlight-retention.constants';
import type {
  HighlightDirectoryFacts,
  HighlightDueAsset,
  HighlightRetentionCutoffs,
} from '../types/highlight-retention.types';

/** Bounded questions and writes of the retention sweepers. */
@Injectable()
export class HighlightSweepRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Expires the clips of ended jobs whose clip retention is over. */
  async expireClips(cutoffs: HighlightRetentionCutoffs, take: number): Promise<number> {
    const due = await this.prisma.highlightClip.findMany({
      where: {
        status: { in: [...HIGHLIGHT_EXPIRABLE_CLIP_STATUSES] },
        job: this.unpinnedClipsDue(cutoffs),
      },
      select: { id: true },
      take,
    });
    if (due.length === 0) return 0;
    const ids = due.map((clip) => clip.id);
    await this.prisma.$transaction([
      this.prisma.highlightRendition.updateMany({
        where: { clipId: { in: ids }, status: { not: HighlightRenditionStatus.DELETED } },
        data: { status: HighlightRenditionStatus.EXPIRED },
      }),
      this.prisma.highlightClip.updateMany({
        where: { id: { in: ids }, status: { in: [...HIGHLIGHT_EXPIRABLE_CLIP_STATUSES] } },
        data: { status: HighlightClipStatus.EXPIRED },
      }),
    ]);
    return ids.length;
  }

  /** Clip files that are due: marked due (a deleted clip), or of an ended job past retention. */
  findDueClipAssets(
    cutoffs: HighlightRetentionCutoffs,
    take: number,
  ): Promise<HighlightDueAsset[]> {
    return this.prisma.highlightAsset.findMany({
      where: {
        kind: { in: [...HIGHLIGHT_CLIP_ASSET_KINDS] },
        deletedAt: null,
        OR: [{ expiresAt: { lte: cutoffs.now } }, { job: this.unpinnedClipsDue(cutoffs) }],
      },
      select: { id: true, jobId: true, relativePath: true },
      orderBy: { createdAt: 'asc' },
      take,
    });
  }

  /** Source, audio and frame files of ended jobs whose source retention is over. */
  findDueWorkAssets(
    cutoffs: HighlightRetentionCutoffs,
    take: number,
  ): Promise<HighlightDueAsset[]> {
    return this.prisma.highlightAsset.findMany({
      where: {
        kind: { in: [...HIGHLIGHT_WORK_ASSET_KINDS] },
        deletedAt: null,
        job: this.sourceDue(cutoffs),
      },
      select: { id: true, jobId: true, relativePath: true },
      orderBy: { createdAt: 'asc' },
      take,
    });
  }

  async markAssetsDeleted(ids: readonly string[], at: Date): Promise<void> {
    await this.prisma.highlightAsset.updateMany({
      where: { id: { in: [...ids] } },
      data: { deletedAt: at },
    });
  }

  async findJobsPastRetention(endedBefore: Date, take: number): Promise<string[]> {
    const rows = await this.prisma.highlightJob.findMany({
      where: this.retiredJobs(endedBefore),
      select: { id: true },
      take,
    });
    return rows.map((row) => row.id);
  }

  retiredJobs(endedBefore: Date): Prisma.HighlightJobWhereInput {
    return {
      status: { in: [...HIGHLIGHT_TERMINAL_JOB_STATUSES] },
      finishedAt: { lte: endedBefore },
    };
  }

  /** A deletion asked for long ago that nobody holds any more. */
  stuckDeletes(requestedBefore: Date, now: Date): Prisma.HighlightJobWhereInput {
    return {
      status: HighlightJobStatus.DELETING,
      deleteRequestedAt: { lte: requestedBefore },
      OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: now } }],
    };
  }

  async findStuckDeletes(requestedBefore: Date, now: Date, take: number): Promise<string[]> {
    const rows = await this.prisma.highlightJob.findMany({
      where: this.stuckDeletes(requestedBefore, now),
      select: { id: true },
      take,
    });
    return rows.map((row) => row.id);
  }

  async deleteOauthStates(expiredBefore: Date): Promise<number> {
    const result = await this.prisma.highlightOauthState.deleteMany({
      where: { expiresAt: { lt: expiredBefore } },
    });
    return result.count;
  }

  /** Days are `YYYY-MM-DD`, so text order is date order. */
  async deleteUserQuotaDays(beforeDay: string): Promise<number> {
    const result = await this.prisma.highlightYoutubeUserQuotaDay.deleteMany({
      where: { day: { lt: beforeDay } },
    });
    return result.count;
  }

  async directoryFacts(
    ids: readonly string[],
    cutoffs: HighlightRetentionCutoffs,
  ): Promise<HighlightDirectoryFacts> {
    const named = { id: { in: [...ids] } };
    const [tombstones, expired, active] = await Promise.all([
      this.prisma.highlightTombstone.findMany({
        where: { jobId: { in: [...ids] } },
        select: { jobId: true },
      }),
      this.prisma.highlightJob.findMany({
        where: { AND: [named, this.sourceDue(cutoffs)] },
        select: { id: true },
      }),
      this.prisma.highlightJob.findMany({
        where: { ...named, status: { notIn: [...HIGHLIGHT_TERMINAL_JOB_STATUSES] } },
        select: { id: true, generation: true },
      }),
    ]);
    return {
      tombstonedIds: tombstones.map((row) => row.jobId),
      sourceExpiredIds: expired.map((row) => row.id),
      activeGenerations: new Map(active.map((row) => [row.id, row.generation])),
    };
  }

  private sourceDue(cutoffs: HighlightRetentionCutoffs): Prisma.HighlightJobWhereInput {
    const fallback: Prisma.HighlightJobWhereInput[] =
      cutoffs.sourceEndedBefore === null
        ? []
        : [{ sourceExpiresAt: null, finishedAt: { lte: cutoffs.sourceEndedBefore } }];
    return {
      status: { in: [...HIGHLIGHT_TERMINAL_JOB_STATUSES] },
      OR: [{ sourceExpiresAt: { lte: cutoffs.now } }, ...fallback],
    };
  }

  /** Clip retention is over, and no upload still needs the files (for at most three more days). */
  private unpinnedClipsDue(cutoffs: HighlightRetentionCutoffs): Prisma.HighlightJobWhereInput {
    const fallback: Prisma.HighlightJobWhereInput[] =
      cutoffs.clipsEndedBefore === null
        ? []
        : [{ clipsExpireAt: null, finishedAt: { lte: cutoffs.clipsEndedBefore } }];
    const pinEnded = new Date(cutoffs.now.getTime() - HIGHLIGHT_UPLOAD_PIN_MS);
    return {
      status: { in: [...HIGHLIGHT_TERMINAL_JOB_STATUSES] },
      AND: [
        { OR: [{ clipsExpireAt: { lte: cutoffs.now } }, ...fallback] },
        {
          OR: [
            {
              publications: {
                none: { status: { in: [...HIGHLIGHT_PINNING_PUBLICATION_STATUSES] } },
              },
            },
            { clipsExpireAt: { lte: pinEnded } },
          ],
        },
      ],
    };
  }
}
