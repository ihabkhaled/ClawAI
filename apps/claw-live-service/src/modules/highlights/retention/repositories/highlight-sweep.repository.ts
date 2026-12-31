import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { HighlightJobStatus } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  HIGHLIGHT_CLIP_ASSET_KINDS,
  HIGHLIGHT_TERMINAL_JOB_STATUSES,
  HIGHLIGHT_WORK_ASSET_KINDS,
} from '../../jobs/constants/highlight-job.constants';
import type { HighlightJobCondition } from '../../contracts/types/highlight-result-retention.types';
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
  async findDueClipAssets(
    cutoffs: HighlightRetentionCutoffs,
    take: number,
  ): Promise<HighlightDueAsset[]> {
    return this.prisma.orm.public.HighlightAsset.where({ deletedAt: null })
      .where((asset) =>
        and(asset.kind.in([...HIGHLIGHT_CLIP_ASSET_KINDS]), asset.expiresAt.lte(cutoffs.now)),
      )
      .select('id', 'jobId', 'relativePath')
      .orderBy((asset) => asset.createdAt.asc())
      .limit(take)
      .all();
  }

  /** Source, audio and frame files of ended jobs whose source retention is over. */
  async findDueWorkAssets(
    cutoffs: HighlightRetentionCutoffs,
    take: number,
  ): Promise<HighlightDueAsset[]> {
    const sourceDue = this.sourceDue(cutoffs);
    return this.prisma.orm.public.HighlightAsset.where({ deletedAt: null })
      .where((asset) =>
        and(asset.kind.in([...HIGHLIGHT_WORK_ASSET_KINDS]), asset.job.some(sourceDue)),
      )
      .select('id', 'jobId', 'relativePath')
      .orderBy((asset) => asset.createdAt.asc())
      .limit(take)
      .all();
  }

  async markAssetsDeleted(ids: readonly string[], at: Date): Promise<void> {
    await this.prisma.orm.public.HighlightAsset.where((asset) =>
      asset.id.in([...ids]),
    ).updateAndCount({ deletedAt: at });
  }

  async findJobsPastRetention(endedBefore: Date, take: number): Promise<string[]> {
    const rows = await this.prisma.orm.public.HighlightJob.where(this.retiredJobs(endedBefore))
      .select('id')
      .limit(take)
      .all();
    return rows.map((row) => row.id);
  }

  retiredJobs(endedBefore: Date): HighlightJobCondition {
    return (job) =>
      and(job.status.in([...HIGHLIGHT_TERMINAL_JOB_STATUSES]), job.finishedAt.lte(endedBefore));
  }

  /** A deletion asked for long ago that nobody holds any more. */
  stuckDeletes(requestedBefore: Date, now: Date): HighlightJobCondition {
    return (job) =>
      and(
        job.status.eq(HighlightJobStatus.DELETING),
        job.deleteRequestedAt.lte(requestedBefore),
        or(job.leaseExpiresAt.isNull(), job.leaseExpiresAt.lt(now)),
      );
  }

  async findStuckDeletes(requestedBefore: Date, now: Date, take: number): Promise<string[]> {
    const rows = await this.prisma.orm.public.HighlightJob.where(
      this.stuckDeletes(requestedBefore, now),
    )
      .select('id')
      .limit(take)
      .all();
    return rows.map((row) => row.id);
  }

  async deleteOauthStates(expiredBefore: Date): Promise<number> {
    const result = await this.prisma.orm.public.HighlightOauthState.where((state) =>
      state.expiresAt.lt(expiredBefore),
    ).deleteAndCount();
    return result;
  }

  /** Days are `YYYY-MM-DD`, so text order is date order. */
  async deleteUserQuotaDays(beforeDay: string): Promise<number> {
    const result = await this.prisma.orm.public.HighlightYoutubeUserQuotaDay.where((day) =>
      day.day.lt(beforeDay),
    ).deleteAndCount();
    return result;
  }

  /** Continues only count on their own UTC day (the daily job limit). */
  async deleteJobContinues(createdBefore: Date): Promise<number> {
    const result = await this.prisma.orm.public.HighlightJobContinue.where((continued) =>
      continued.createdAt.lt(createdBefore),
    ).deleteAndCount();
    return result;
  }

  async directoryFacts(
    ids: readonly string[],
    cutoffs: HighlightRetentionCutoffs,
  ): Promise<HighlightDirectoryFacts> {
    const sourceDue = this.sourceDue(cutoffs);
    const [tombstones, expired, active] = await Promise.all([
      this.prisma.orm.public.HighlightTombstone.where((tombstone) => tombstone.jobId.in([...ids]))
        .select('jobId')
        .all(),
      this.prisma.orm.public.HighlightJob.where((job) => job.id.in([...ids]))
        .where(sourceDue)
        .select('id')
        .all(),
      this.prisma.orm.public.HighlightJob.where((job) =>
        and(job.id.in([...ids]), job.status.notIn([...HIGHLIGHT_TERMINAL_JOB_STATUSES])),
      )
        .select('id', 'generation')
        .all(),
    ]);
    return {
      tombstonedIds: tombstones.map((row) => row.jobId),
      sourceExpiredIds: expired.map((row) => row.id),
      activeGenerations: new Map(active.map((row) => [row.id, row.generation])),
    };
  }

  private sourceDue(cutoffs: HighlightRetentionCutoffs): HighlightJobCondition {
    const { now, sourceEndedBefore } = cutoffs;
    return (job) =>
      and(
        job.status.in([...HIGHLIGHT_TERMINAL_JOB_STATUSES]),
        or(
          job.sourceExpiresAt.lte(now),
          ...(sourceEndedBefore === null
            ? []
            : [and(job.sourceExpiresAt.isNull(), job.finishedAt.lte(sourceEndedBefore))]),
        ),
      );
  }
}
