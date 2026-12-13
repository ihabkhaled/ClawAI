import { Injectable } from '@nestjs/common';

import { HighlightJobStatus, type Prisma } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  HIGHLIGHT_CLIP_ASSET_KINDS,
  HIGHLIGHT_TERMINAL_JOB_STATUSES,
  HIGHLIGHT_WORK_ASSET_KINDS,
} from '../../jobs/constants/highlight-job.constants';
import type {
  HighlightDirectoryFacts,
  HighlightDueAsset,
  HighlightRetentionCutoffs,
} from '../types/highlight-retention.types';

/** Bounded questions and writes of the retention sweepers. */
@Injectable()
export class HighlightSweepRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Files marked due on their own: those of a clip its owner deleted. The files of an expired job
   * belong to the result wipe.
   */
  findDueClipAssets(
    cutoffs: HighlightRetentionCutoffs,
    take: number,
  ): Promise<HighlightDueAsset[]> {
    return this.prisma.highlightAsset.findMany({
      where: {
        kind: { in: [...HIGHLIGHT_CLIP_ASSET_KINDS] },
        deletedAt: null,
        expiresAt: { lte: cutoffs.now },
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

  /** Continues only count on their own UTC day (the daily job limit). */
  async deleteJobContinues(createdBefore: Date): Promise<number> {
    const result = await this.prisma.highlightJobContinue.deleteMany({
      where: { createdAt: { lt: createdBefore } },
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
}
