import { Injectable } from '@nestjs/common';

import { Prisma, ResearchJobBilling, ResearchJobStatus } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { DEEP_DASHBOARD_MAX_REASONS } from '../constants/deep-dashboard.constants';
import {
  adminJobSelect,
  adminJobWhere,
  refundedJobWhere,
} from '../utilities/deep-dashboard-query.utility';
import type { DeepAdminJobsQueryDto } from '../dto/deep-dashboard.dto';
import type {
  DeepAdminJobsPageRows,
  DeepCoverageTotals,
  DeepDashboardCount,
  DeepQueueCounts,
  DeepStatusPlanCount,
} from '../types/deep-dashboard.types';

/**
 * Read-only aggregates for the admin dashboard. Every read is bounded by the `createdAt` index (a window of at
 * most 30 days) or by the `status` index (the live queue), and none selects a question, a report or a source text.
 */
@Injectable()
export class ResearchJobDashboardRepository {
  constructor(private readonly prisma: PrismaService) {}

  async statusByPlan(from: Date): Promise<DeepStatusPlanCount[]> {
    const rows = await this.prisma.researchJob.groupBy({
      by: ['planSlug', 'status'],
      where: { createdAt: { gte: from } },
      _count: { _all: true },
    });
    return rows.map((row) => ({
      planSlug: row.planSlug,
      status: row.status,
      count: row._count._all,
    }));
  }

  async coverage(from: Date): Promise<DeepCoverageTotals> {
    const { _sum: sum } = await this.prisma.researchJob.aggregate({
      where: { createdAt: { gte: from } },
      _sum: {
        pagesAttempted: true,
        pagesRead: true,
        pagesReplaced: true,
        pagesBlocked: true,
        searchesAnswered: true,
        failedQueries: true,
        costMicroUsd: true,
        vendorCostMicroUsd: true,
      },
    });
    return {
      pagesAttempted: sum.pagesAttempted ?? 0,
      pagesRead: sum.pagesRead ?? 0,
      pagesReplaced: sum.pagesReplaced ?? 0,
      pagesBlocked: sum.pagesBlocked ?? 0,
      // K2's "sent" is answered plus failed result-page requests, the unit `searchesAnswered` counts. It used to be the
      // vendor `searchCalls` (a different unit), so answered could pass sent (417 of 286) and K2 stayed 100% while
      // queries failed (fin-live-jobs).
      searchesSent: (sum.searchesAnswered ?? 0) + (sum.failedQueries ?? 0),
      searchesAnswered: sum.searchesAnswered ?? 0,
      costMicroUsd: Number(sum.costMicroUsd ?? 0n),
      vendorCostMicroUsd: Number(sum.vendorCostMicroUsd ?? 0n),
    };
  }

  async queue(): Promise<DeepQueueCounts> {
    const [grouped, oldest] = await Promise.all([
      this.prisma.researchJob.groupBy({
        by: ['status'],
        where: {
          status: {
            in: [ResearchJobStatus.QUEUED, ResearchJobStatus.RUNNING, ResearchJobStatus.WRITING],
          },
        },
        _count: { _all: true },
      }),
      this.prisma.researchJob.aggregate({
        where: { status: ResearchJobStatus.QUEUED },
        _min: { createdAt: true },
      }),
    ]);
    const countOf = (status: ResearchJobStatus): number =>
      grouped.find((row) => row.status === status)?._count._all ?? 0;
    return {
      queued: countOf(ResearchJobStatus.QUEUED),
      running: countOf(ResearchJobStatus.RUNNING),
      writing: countOf(ResearchJobStatus.WRITING),
      oldestQueuedAt: oldest._min.createdAt,
    };
  }

  /** Why pages were not read, by the stored code only; never a URL. */
  async failureReasons(from: Date): Promise<DeepDashboardCount[]> {
    const rows = await this.prisma.$queryRaw<{ code: string; total: bigint }[]>(Prisma.sql`
      SELECT s."failureCode" AS "code", count(*) AS "total"
      FROM "research_job_sources" s
      JOIN "research_jobs" j ON j."id" = s."jobId"
      WHERE j."createdAt" >= ${from} AND s."failureCode" IS NOT NULL
      GROUP BY s."failureCode"
      ORDER BY count(*) DESC
      LIMIT ${DEEP_DASHBOARD_MAX_REASONS}`);
    return rows.map((row) => ({ code: row.code, count: Number(row.total) }));
  }

  /** How the pages that were read were reached (live, feed, API, vendor, archive, snippet). */
  async readRoutes(from: Date): Promise<DeepDashboardCount[]> {
    const rows = await this.prisma.$queryRaw<{ code: string; total: bigint }[]>(Prisma.sql`
      SELECT s."readRoute"::text AS "code", count(*) AS "total"
      FROM "research_job_sources" s
      JOIN "research_jobs" j ON j."id" = s."jobId"
      WHERE j."createdAt" >= ${from} AND s."fetched" = true
      GROUP BY s."readRoute"
      ORDER BY count(*) DESC
      LIMIT ${DEEP_DASHBOARD_MAX_REASONS}`);
    return rows.map((row) => ({ code: row.code, count: Number(row.total) }));
  }

  /** Jobs whose count went back to the owner, and the paid ones among them with their price. */
  async refunds(
    from: Date,
  ): Promise<{ jobs: number; paidJobs: number; paidValueMicroUsd: number }> {
    const where = refundedJobWhere(from);
    const paid = { ...where, billing: ResearchJobBilling.PAID };
    const [jobs, paidTotals] = await Promise.all([
      this.prisma.researchJob.count({ where }),
      this.prisma.researchJob.aggregate({
        where: paid,
        _count: { _all: true },
        _sum: { priceMicroUsd: true },
      }),
    ]);
    return {
      jobs,
      paidJobs: paidTotals._count._all,
      paidValueMicroUsd: Number(paidTotals._sum.priceMicroUsd ?? 0n),
    };
  }

  async vendorSpendSince(since: Date): Promise<number> {
    const total = await this.prisma.researchJob.aggregate({
      where: { createdAt: { gte: since } },
      _sum: { vendorCostMicroUsd: true },
    });
    return Number(total._sum.vendorCostMicroUsd ?? 0n);
  }

  /** One page of every user's jobs, newest first. The `select` is the whole privacy rule: metadata columns only. */
  async listPage(query: DeepAdminJobsQueryDto, now: Date): Promise<DeepAdminJobsPageRows> {
    const where = adminJobWhere(query, now);
    const [rows, total] = await Promise.all([
      this.prisma.researchJob.findMany({
        where,
        select: adminJobSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.researchJob.count({ where }),
    ]);
    return { rows, total };
  }
}
