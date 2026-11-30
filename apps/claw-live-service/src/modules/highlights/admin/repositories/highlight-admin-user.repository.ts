import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  HIGHLIGHT_ACTIVE_JOB_STATUSES,
  HIGHLIGHT_CLIP_ASSET_KINDS,
} from '../../jobs/constants/highlight-job.constants';
import {
  HIGHLIGHT_ADMIN_DAY_MS,
  HIGHLIGHT_ADMIN_JOB_SELECT,
  HIGHLIGHT_ADMIN_USER_COSTED_JOBS_MAX,
  HIGHLIGHT_ADMIN_USER_RECENT_JOBS,
} from '../constants/highlight-admin.constants';
import type { HighlightAdminUserCounts } from '../types/highlight-admin.types';

/** One user's Highlight rows, read only. No title, URL or transcript is selected. */
@Injectable()
export class HighlightAdminUserRepository {
  constructor(private readonly prisma: PrismaService) {}

  async counts(userId: string, now: Date, monthStart: Date): Promise<HighlightAdminUserCounts> {
    const dayAgo = new Date(now.getTime() - HIGHLIGHT_ADMIN_DAY_MS);
    const [jobsLast24Hours, activeJobs, stored, jobs, recentJobs] = await Promise.all([
      this.prisma.highlightJob.count({ where: { userId, createdAt: { gte: dayAgo } } }),
      this.prisma.highlightJob.count({
        where: { userId, status: { in: [...HIGHLIGHT_ACTIVE_JOB_STATUSES] } },
      }),
      this.prisma.highlightAsset.aggregate({
        where: { job: { userId }, kind: { in: [...HIGHLIGHT_CLIP_ASSET_KINDS] }, deletedAt: null },
        _sum: { bytes: true },
      }),
      this.prisma.highlightJob.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: HIGHLIGHT_ADMIN_USER_COSTED_JOBS_MAX,
        select: { id: true },
      }),
      this.prisma.highlightJob.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: HIGHLIGHT_ADMIN_USER_RECENT_JOBS,
        select: HIGHLIGHT_ADMIN_JOB_SELECT,
      }),
    ]);
    return {
      jobsLast24Hours,
      activeJobs,
      storedClipBytes: stored._sum.bytes ?? 0n,
      platformCostThisMonthMicroUsd: await this.platformCost(
        jobs.map((job) => job.id),
        monthStart,
      ),
      recentJobs,
    };
  }

  private async platformCost(jobIds: string[], since: Date): Promise<bigint> {
    if (jobIds.length === 0) return 0n;
    const sum = await this.prisma.highlightProviderCost.aggregate({
      where: { jobId: { in: jobIds }, createdAt: { gte: since } },
      _sum: { costMicroUsd: true },
    });
    return sum._sum.costMicroUsd ?? 0n;
  }
}
