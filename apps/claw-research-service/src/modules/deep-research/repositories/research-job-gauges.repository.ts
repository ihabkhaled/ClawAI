import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { ResearchJobBilling, ResearchJobStatus } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { platformFaultRefundWhere } from '../utilities/deep-dashboard-query.utility';
import {
  ACTIVE_JOB_STATUSES,
  dueJob,
  PAUSED_JOB_STATUSES,
} from '../utilities/deep-job-queries.utility';
import { timeParam } from '../utilities/deep-sql.utility';
import { knownPricePolicy, unsettledUnknownPolicy } from '../utilities/deep-price-policy.utility';

/** The few cheap reads behind the Deep research gauges. Each is bounded by an index or a single-row statistic. */
@Injectable()
export class ResearchJobGaugesRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** `nextRunAt` of the oldest RUNNING job whose worker lease ran out and that is due again: a worker that died or stopped ticking (index: status, nextRunAt). */
  async oldestDueSince(now: Date): Promise<Date | null> {
    const row = await this.prisma.orm.public.ResearchJob.where(dueJob(now))
      .where({ status: ResearchJobStatus.RUNNING })
      .aggregate((agg) => ({ minNextRunAt: agg.min('nextRunAt') }));
    return row.minNextRunAt;
  }

  /** `finishedAt` of the oldest ended job that still owes auth-service its settlement and that this image can settle (not exempt, has a key). */
  async oldestUnsettledSince(): Promise<Date | null> {
    const row = await this.prisma.orm.public.ResearchJob.where((job) =>
      and(
        job.settledAt.isNull(),
        job.requestKey.isNotNull(),
        job.billing.neq(ResearchJobBilling.EXEMPT),
        job.status.in([
          ResearchJobStatus.COMPLETED,
          ResearchJobStatus.COMPLETED_PARTIAL,
          ResearchJobStatus.CANCELLED,
          ResearchJobStatus.FAILED,
        ]),
        knownPricePolicy()(job),
      ),
    ).aggregate((agg) => ({ minFinishedAt: agg.min('finishedAt') }));
    return row.minFinishedAt;
  }

  /** Jobs still owed a settlement that wait for an image that runs their price rule. */
  async unknownPriceRule(): Promise<number> {
    return this.prisma.orm.public.ResearchJob.where(unsettledUnknownPolicy())
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /**
   * Jobs not ended that no longer move: past their lifetime, past the owner's answer deadline, or working with no
   * write since the cutoff. A queue or a pause inside its time is not stuck.
   */
  async stuckJobs(cutoff: Date): Promise<number> {
    return this.prisma.orm.public.ResearchJob.where((job) =>
      and(
        job.status.in(ACTIVE_JOB_STATUSES),
        or(
          job.expiresAt.lt(cutoff),
          and(job.status.in(PAUSED_JOB_STATUSES), job.decisionDeadlineAt.lt(cutoff)),
          and(
            job.status.in([
              ResearchJobStatus.RUNNING,
              ResearchJobStatus.WRITING,
              ResearchJobStatus.EXTENDING,
            ]),
            job.updatedAt.lt(cutoff),
          ),
        ),
      ),
    )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /**
   * Jobs not ended, or ended since `since`, that cost more than their limit plus the tolerance, or hold a call billed
   * above what was held for it (the platform carries that difference).
   */
  async overspentJobs(since: Date, tolerancePercent: number): Promise<number> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
        SELECT count(*) AS "total" FROM "research_jobs" j
        WHERE (j."finishedAt" IS NULL OR j."finishedAt" >= ${timeParam(since)})
          AND (
            j."costMicroUsd" > j."maxCostMicroUsd" + j."maxCostMicroUsd" * ${tolerancePercent}::int / 100
            OR EXISTS (
              SELECT 1 FROM "research_job_charges" c
              WHERE c."jobId" = j."id" AND c."costMicroUsd" > c."maxMicroUsd"
            )
          )`
        .returnsRow({ total: 'pg/int8@1' })
        .build(),
    );
    return Number(rows[0]?.total ?? 0n);
  }

  /** Jobs delivered since `since` with fewer searches answered, or pages read, than the success line. */
  async underSuccessLine(since: Date, linePercent: number): Promise<number> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
        SELECT count(*) AS "total" FROM "research_jobs"
        WHERE "finishedAt" >= ${timeParam(since)}
          AND "status" IN ('COMPLETED', 'COMPLETED_PARTIAL')
          AND (
            "searchesAnswered" * 100 < ("searchesAnswered" + "failedQueries") * ${linePercent}::int
            OR "pagesRead" * 100 < "pagesAttempted" * ${linePercent}::int
          )`
        .returnsRow({ total: 'pg/int8@1' })
        .build(),
    );
    return Number(rows[0]?.total ?? 0n);
  }

  async platformFaultRefunds(since: Date): Promise<number> {
    return this.prisma.orm.public.ResearchJob.where(platformFaultRefundWhere(since))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async providersOutOfCredit(): Promise<number> {
    return this.prisma.orm.public.SearchProvider.where((provider) =>
      provider.creditExhaustedAt.isNotNull(),
    )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async databaseSizeBytes(): Promise<number> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`SELECT pg_database_size(current_database()) AS "size"`
        .returnsRow({ size: 'pg/int8@1' })
        .build(),
    );
    return Number(rows[0]?.size ?? 0n);
  }
}
