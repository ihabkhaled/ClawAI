import { Injectable } from '@nestjs/common';

import { ResearchJobBilling, ResearchJobStatus } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { DEEP_DASHBOARD_MAX_REASONS } from '../constants/deep-dashboard.constants';
import {
  adminJobSelect,
  adminJobWhere,
  refundedJobWhere,
} from '../utilities/deep-dashboard-query.utility';
import { timeParam } from '../utilities/deep-sql.utility';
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
    return this.prisma.orm.public.ResearchJob.where((job) => job.createdAt.gte(from))
      .groupBy('planSlug', 'status')
      .aggregate((agg) => ({ count: agg.count() }));
  }

  async coverage(from: Date): Promise<DeepCoverageTotals> {
    const sum = await this.prisma.orm.public.ResearchJob.where((job) =>
      job.createdAt.gte(from),
    ).aggregate((agg) => ({
      pagesAttempted: agg.sum('pagesAttempted'),
      pagesRead: agg.sum('pagesRead'),
      pagesReplaced: agg.sum('pagesReplaced'),
      pagesBlocked: agg.sum('pagesBlocked'),
      searchesAnswered: agg.sum('searchesAnswered'),
      failedQueries: agg.sum('failedQueries'),
      costMicroUsd: agg.sumBigInt('costMicroUsd'),
      vendorCostMicroUsd: agg.sumBigInt('vendorCostMicroUsd'),
    }));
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
      this.prisma.orm.public.ResearchJob.where((job) =>
        job.status.in([
          ResearchJobStatus.QUEUED,
          ResearchJobStatus.RUNNING,
          ResearchJobStatus.WRITING,
        ]),
      )
        .groupBy('status')
        .aggregate((agg) => ({ count: agg.count() })),
      this.prisma.orm.public.ResearchJob.where({ status: ResearchJobStatus.QUEUED }).aggregate(
        (agg) => ({ minCreatedAt: agg.min('createdAt') }),
      ),
    ]);
    const countOf = (status: ResearchJobStatus): number =>
      grouped.find((row) => row.status === status)?.count ?? 0;
    return {
      queued: countOf(ResearchJobStatus.QUEUED),
      running: countOf(ResearchJobStatus.RUNNING),
      writing: countOf(ResearchJobStatus.WRITING),
      oldestQueuedAt: oldest.minCreatedAt,
    };
  }

  /** Why pages were not read, by the stored code only; never a URL. */
  async failureReasons(from: Date): Promise<DeepDashboardCount[]> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
        SELECT s."failureCode" AS "code", count(*) AS "total"
        FROM "research_job_sources" s
        JOIN "research_jobs" j ON j."id" = s."jobId"
        WHERE j."createdAt" >= ${timeParam(from)} AND s."failureCode" IS NOT NULL
        GROUP BY s."failureCode"
        ORDER BY count(*) DESC
        LIMIT ${DEEP_DASHBOARD_MAX_REASONS}`
        .returnsRow({ code: 'pg/text@1', total: 'pg/int8@1' })
        .build(),
    );
    return rows.map((row) => ({ code: row.code, count: Number(row.total) }));
  }

  /** How the pages that were read were reached (live, feed, API, vendor, archive, snippet). */
  async readRoutes(from: Date): Promise<DeepDashboardCount[]> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
        SELECT s."readRoute"::text AS "code", count(*) AS "total"
        FROM "research_job_sources" s
        JOIN "research_jobs" j ON j."id" = s."jobId"
        WHERE j."createdAt" >= ${timeParam(from)} AND s."fetched" = true
        GROUP BY s."readRoute"
        ORDER BY count(*) DESC
        LIMIT ${DEEP_DASHBOARD_MAX_REASONS}`
        // A page read before routes were recorded has none.
        .returnsRow({ code: { codecId: 'pg/text@1', nullable: true }, total: 'pg/int8@1' })
        .build(),
    );
    // A null code is passed on as it was; the SQL type says it can happen.
    return rows.map((row) => ({ code: row.code as string, count: Number(row.total) }));
  }

  /** Jobs whose count went back to the owner, and the paid ones among them with their price. */
  async refunds(
    from: Date,
  ): Promise<{ jobs: number; paidJobs: number; paidValueMicroUsd: number }> {
    const where = refundedJobWhere(from);
    const [jobs, paidTotals] = await Promise.all([
      this.prisma.orm.public.ResearchJob.where(where)
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total),
      this.prisma.orm.public.ResearchJob.where(where)
        .where({ billing: ResearchJobBilling.PAID })
        .aggregate((agg) => ({
          count: agg.count(),
          priceMicroUsd: agg.sumBigInt('priceMicroUsd'),
        })),
    ]);
    return {
      jobs,
      paidJobs: paidTotals.count,
      paidValueMicroUsd: Number(paidTotals.priceMicroUsd ?? 0n),
    };
  }

  async vendorSpendSince(since: Date): Promise<number> {
    const total = await this.prisma.orm.public.ResearchJob.where((job) =>
      job.createdAt.gte(since),
    ).aggregate((agg) => ({ sumVendorCostMicroUsd: agg.sumBigInt('vendorCostMicroUsd') }));
    return Number(total.sumVendorCostMicroUsd ?? 0n);
  }

  /** One page of every user's jobs, newest first. The `select` is the whole privacy rule: metadata columns only. */
  async listPage(query: DeepAdminJobsQueryDto, now: Date): Promise<DeepAdminJobsPageRows> {
    const where = adminJobWhere(query, now);
    const [rows, total] = await Promise.all([
      this.prisma.orm.public.ResearchJob.where(where)
        .select(...adminJobSelect)
        .orderBy([(job) => job.createdAt.desc(), (job) => job.id.desc()])
        .offset((query.page - 1) * query.limit)
        .limit(query.limit)
        .all(),
      this.prisma.orm.public.ResearchJob.where(where)
        .aggregate((agg) => ({ total: agg.count() }))
        .then((counted) => counted.total),
    ]);
    return { rows, total };
  }
}
