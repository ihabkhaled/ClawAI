import { and } from '@prisma/orm-postgres/orm-client';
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
      this.prisma.orm.public.HighlightJob.where({ userId })
        .where((job) => job.createdAt.gte(dayAgo))
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total),
      this.prisma.orm.public.HighlightJob.where({ userId })
        .where((job) => job.status.in([...HIGHLIGHT_ACTIVE_JOB_STATUSES]))
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total),
      this.prisma.orm.public.HighlightAsset.where({ deletedAt: null })
        .where((asset) =>
          and(asset.job.some({ userId }), asset.kind.in([...HIGHLIGHT_CLIP_ASSET_KINDS])),
        )
        .aggregate((agg) => ({ sumBytes: agg.sumBigInt('bytes') })),
      this.prisma.orm.public.HighlightJob.where({ userId })
        .select('id')
        .orderBy((job) => job.createdAt.desc())
        .limit(HIGHLIGHT_ADMIN_USER_COSTED_JOBS_MAX)
        .all(),
      this.prisma.orm.public.HighlightJob.where({ userId })
        .select(...HIGHLIGHT_ADMIN_JOB_SELECT)
        .orderBy((job) => job.createdAt.desc())
        .limit(HIGHLIGHT_ADMIN_USER_RECENT_JOBS)
        .all(),
    ]);
    return {
      jobsLast24Hours,
      activeJobs,
      storedClipBytes: stored.sumBytes ?? 0n,
      platformCostThisMonthMicroUsd: await this.platformCost(
        jobs.map((job) => job.id),
        monthStart,
      ),
      recentJobs,
    };
  }

  private async platformCost(jobIds: string[], since: Date): Promise<bigint> {
    if (jobIds.length === 0) return 0n;
    const sum = await this.prisma.orm.public.HighlightProviderCost.where((cost) =>
      and(cost.jobId.in(jobIds), cost.createdAt.gte(since)),
    ).aggregate((agg) => ({ sumCostMicroUsd: agg.sumBigInt('costMicroUsd') }));
    return sum.sumCostMicroUsd ?? 0n;
  }
}
