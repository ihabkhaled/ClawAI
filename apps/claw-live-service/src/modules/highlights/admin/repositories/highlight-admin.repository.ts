import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { HighlightJobStatus } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_CANCELLABLE_JOB_STATUSES } from '../../jobs/constants/highlight-job.constants';
import type { HighlightListPosition } from '../../jobs/types/highlight-job-records.types';
import { HIGHLIGHT_ADMIN_JOB_SELECT } from '../constants/highlight-admin.constants';
import type {
  HighlightAdminCounts,
  HighlightAdminJobCondition,
  HighlightAdminJobRow,
  HighlightAdminWindows,
} from '../types/highlight-admin.types';

@Injectable()
export class HighlightAdminRepository {
  constructor(private readonly prisma: PrismaService) {}

  async counts(windows: HighlightAdminWindows): Promise<HighlightAdminCounts> {
    const since = windows.last24Hours;
    const [activeJobs, queuedJobs, created, deleted, failedLast24Hours] = await Promise.all([
      this.countJobs((job) =>
        job.status.in([HighlightJobStatus.RUNNING, HighlightJobStatus.CANCELLING]),
      ),
      this.countJobs((job) => job.status.eq(HighlightJobStatus.QUEUED)),
      this.countJobs((job) => job.createdAt.gte(since)),
      this.prisma.orm.public.HighlightTombstone.where((tombstone) =>
        tombstone.jobCreatedAt.gte(since),
      )
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total),
      this.countJobs((job) =>
        and(job.status.eq(HighlightJobStatus.FAILED), job.finishedAt.gte(since)),
      ),
    ]);
    return {
      activeJobs,
      queuedJobs,
      jobsLast24Hours: created + deleted,
      failedLast24Hours,
      storedBytes: await this.storedBytes(),
      youtubeInsertsToday: await this.youtubeInserts(windows.quotaDay),
      providerCostTodayMicroUsd: await this.providerCostSince(windows.utcDayStart),
      freeProviderCostTodayMicroUsd: await this.providerCostSince(windows.utcDayStart, true),
    };
  }

  async listJobs(
    after: HighlightListPosition | null,
    take: number,
  ): Promise<HighlightAdminJobRow[]> {
    return this.prisma.orm.public.HighlightJob.with(
      (query) =>
        after !== null &&
        query.where((job) =>
          or(
            job.createdAt.lt(after.createdAt),
            and(job.createdAt.eq(after.createdAt), job.id.lt(after.id)),
          ),
        ),
    )
      .select(...HIGHLIGHT_ADMIN_JOB_SELECT)
      .orderBy([(job) => job.createdAt.desc(), (job) => job.id.desc()])
      .limit(take)
      .all();
  }

  findJob(jobId: string): Promise<HighlightAdminJobRow | null> {
    return this.prisma.orm.public.HighlightJob.where({ id: jobId })
      .select(...HIGHLIGHT_ADMIN_JOB_SELECT)
      .first();
  }

  /** The same transition a user's cancel makes; the engine does the stopping. */
  async requestStop(jobId: string, at: Date): Promise<boolean> {
    const result = await this.prisma.orm.public.HighlightJob.where({ id: jobId })
      .where((job) => job.status.in([...HIGHLIGHT_CANCELLABLE_JOB_STATUSES]))
      .updateAndCount({
        status: HighlightJobStatus.CANCELLING,
        cancelRequestedAt: at,
        resumeAt: null,
        pauseReason: null,
      });
    return result === 1;
  }

  private async countJobs(condition: HighlightAdminJobCondition): Promise<number> {
    const { total } = await this.prisma.orm.public.HighlightJob.where(condition).aggregate(
      (agg) => ({ total: agg.count() }),
    );
    return total;
  }

  private async storedBytes(): Promise<bigint> {
    const result = await this.prisma.orm.public.HighlightAsset.where({ deletedAt: null }).aggregate(
      (agg) => ({ sumBytes: agg.sumBigInt('bytes') }),
    );
    return result.sumBytes ?? 0n;
  }

  private async youtubeInserts(day: string): Promise<number> {
    const row = await this.prisma.orm.public.HighlightYoutubeQuotaDay.where({ day }).first();
    return row?.insertCount ?? 0;
  }

  private async providerCostSince(since: Date, freeJobsOnly = false): Promise<bigint> {
    const result = await this.prisma.orm.public.HighlightProviderCost.where((cost) =>
      cost.createdAt.gte(since),
    )
      .with((query) => (freeJobsOnly ? query.where({ freeJob: true }) : query))
      .aggregate((agg) => ({ sumCostMicroUsd: agg.sumBigInt('costMicroUsd') }));
    return result.sumCostMicroUsd ?? 0n;
  }
}
