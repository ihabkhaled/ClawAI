import { Injectable } from '@nestjs/common';

import { HighlightJobStatus, type Prisma } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_CANCELLABLE_JOB_STATUSES } from '../../jobs/constants/highlight-job.constants';
import type { HighlightListPosition } from '../../jobs/types/highlight-job-records.types';
import { HIGHLIGHT_ADMIN_JOB_SELECT } from '../constants/highlight-admin.constants';
import type {
  HighlightAdminCounts,
  HighlightAdminJobRow,
  HighlightAdminWindows,
} from '../types/highlight-admin.types';

@Injectable()
export class HighlightAdminRepository {
  constructor(private readonly prisma: PrismaService) {}

  async counts(windows: HighlightAdminWindows): Promise<HighlightAdminCounts> {
    const since = { gte: windows.last24Hours };
    const [activeJobs, queuedJobs, created, deleted, failedLast24Hours] = await Promise.all([
      this.countJobs({
        status: { in: [HighlightJobStatus.RUNNING, HighlightJobStatus.CANCELLING] },
      }),
      this.countJobs({ status: HighlightJobStatus.QUEUED }),
      this.countJobs({ createdAt: since }),
      this.prisma.highlightTombstone.count({ where: { jobCreatedAt: since } }),
      this.countJobs({ status: HighlightJobStatus.FAILED, finishedAt: since }),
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

  listJobs(after: HighlightListPosition | null, take: number): Promise<HighlightAdminJobRow[]> {
    const where: Prisma.HighlightJobWhereInput =
      after === null
        ? {}
        : {
            OR: [
              { createdAt: { lt: after.createdAt } },
              { createdAt: after.createdAt, id: { lt: after.id } },
            ],
          };
    return this.prisma.highlightJob.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      select: HIGHLIGHT_ADMIN_JOB_SELECT,
    });
  }

  findJob(jobId: string): Promise<HighlightAdminJobRow | null> {
    return this.prisma.highlightJob.findUnique({
      where: { id: jobId },
      select: HIGHLIGHT_ADMIN_JOB_SELECT,
    });
  }

  /** The same transition a user's cancel makes; the engine does the stopping. */
  async requestStop(jobId: string, at: Date): Promise<boolean> {
    const result = await this.prisma.highlightJob.updateMany({
      where: { id: jobId, status: { in: [...HIGHLIGHT_CANCELLABLE_JOB_STATUSES] } },
      data: {
        status: HighlightJobStatus.CANCELLING,
        cancelRequestedAt: at,
        resumeAt: null,
        pauseReason: null,
      },
    });
    return result.count === 1;
  }

  private countJobs(where: Prisma.HighlightJobWhereInput): Promise<number> {
    return this.prisma.highlightJob.count({ where });
  }

  private async storedBytes(): Promise<bigint> {
    const result = await this.prisma.highlightAsset.aggregate({
      where: { deletedAt: null },
      _sum: { bytes: true },
    });
    return result._sum.bytes ?? 0n;
  }

  private async youtubeInserts(day: string): Promise<number> {
    const row = await this.prisma.highlightYoutubeQuotaDay.findUnique({ where: { day } });
    return row?.insertCount ?? 0;
  }

  private async providerCostSince(since: Date, freeJobsOnly = false): Promise<bigint> {
    const result = await this.prisma.highlightProviderCost.aggregate({
      where: { createdAt: { gte: since }, ...(freeJobsOnly ? { freeJob: true } : {}) },
      _sum: { costMicroUsd: true },
    });
    return result._sum.costMicroUsd ?? 0n;
  }
}
