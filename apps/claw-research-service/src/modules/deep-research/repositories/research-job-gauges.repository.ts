import { Injectable } from '@nestjs/common';

import { Prisma, ResearchJobBilling, ResearchJobStatus } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { platformFaultRefundWhere } from '../utilities/deep-dashboard-query.utility';
import {
  ACTIVE_JOB_STATUSES,
  dueJob,
  PAUSED_JOB_STATUSES,
} from '../utilities/deep-job-queries.utility';
import { knownPricePolicy, unsettledUnknownPolicy } from '../utilities/deep-price-policy.utility';

/** The few cheap reads behind the Deep research gauges. Each is bounded by an index or a single-row statistic. */
@Injectable()
export class ResearchJobGaugesRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** `nextRunAt` of the oldest RUNNING job whose worker lease ran out and that is due again: a worker that died or stopped ticking (index: status, nextRunAt). */
  async oldestDueSince(now: Date): Promise<Date | null> {
    const row = await this.prisma.researchJob.aggregate({
      where: { ...dueJob(now), status: ResearchJobStatus.RUNNING },
      _min: { nextRunAt: true },
    });
    return row._min.nextRunAt;
  }

  /** `finishedAt` of the oldest ended job that still owes auth-service its settlement and that this image can settle (not exempt, has a key). */
  async oldestUnsettledSince(): Promise<Date | null> {
    const row = await this.prisma.researchJob.aggregate({
      where: {
        settledAt: null,
        requestKey: { not: null },
        billing: { not: ResearchJobBilling.EXEMPT },
        status: {
          in: [
            ResearchJobStatus.COMPLETED,
            ResearchJobStatus.COMPLETED_PARTIAL,
            ResearchJobStatus.CANCELLED,
            ResearchJobStatus.FAILED,
          ],
        },
        AND: [knownPricePolicy()],
      },
      _min: { finishedAt: true },
    });
    return row._min.finishedAt;
  }

  /** Jobs still owed a settlement that wait for an image that runs their price rule. */
  async unknownPriceRule(): Promise<number> {
    return this.prisma.researchJob.count({ where: unsettledUnknownPolicy() });
  }

  /**
   * Jobs not ended that no longer move: past their lifetime, past the owner's answer deadline, or working with no
   * write since the cutoff. A queue or a pause inside its time is not stuck.
   */
  async stuckJobs(cutoff: Date): Promise<number> {
    return this.prisma.researchJob.count({
      where: {
        status: { in: ACTIVE_JOB_STATUSES },
        OR: [
          { expiresAt: { lt: cutoff } },
          { status: { in: PAUSED_JOB_STATUSES }, decisionDeadlineAt: { lt: cutoff } },
          {
            status: {
              in: [
                ResearchJobStatus.RUNNING,
                ResearchJobStatus.WRITING,
                ResearchJobStatus.EXTENDING,
              ],
            },
            updatedAt: { lt: cutoff },
          },
        ],
      },
    });
  }

  /**
   * Jobs not ended, or ended since `since`, that cost more than their limit plus the tolerance, or hold a call billed
   * above what was held for it (the platform carries that difference).
   */
  async overspentJobs(since: Date, tolerancePercent: number): Promise<number> {
    const rows = await this.prisma.$queryRaw<{ total: bigint }[]>(Prisma.sql`
      SELECT count(*) AS "total" FROM "research_jobs" j
      WHERE (j."finishedAt" IS NULL OR j."finishedAt" >= ${since})
        AND (
          j."costMicroUsd" > j."maxCostMicroUsd" + j."maxCostMicroUsd" * ${tolerancePercent}::int / 100
          OR EXISTS (
            SELECT 1 FROM "research_job_charges" c
            WHERE c."jobId" = j."id" AND c."costMicroUsd" > c."maxMicroUsd"
          )
        )`);
    return Number(rows[0]?.total ?? 0n);
  }

  /** Jobs delivered since `since` with fewer searches answered, or pages read, than the success line. */
  async underSuccessLine(since: Date, linePercent: number): Promise<number> {
    const rows = await this.prisma.$queryRaw<{ total: bigint }[]>(Prisma.sql`
      SELECT count(*) AS "total" FROM "research_jobs"
      WHERE "finishedAt" >= ${since}
        AND "status" IN ('COMPLETED', 'COMPLETED_PARTIAL')
        AND (
          "searchesAnswered" * 100 < ("searchesAnswered" + "failedQueries") * ${linePercent}::int
          OR "pagesRead" * 100 < "pagesAttempted" * ${linePercent}::int
        )`);
    return Number(rows[0]?.total ?? 0n);
  }

  async platformFaultRefunds(since: Date): Promise<number> {
    return this.prisma.researchJob.count({ where: platformFaultRefundWhere(since) });
  }

  async providersOutOfCredit(): Promise<number> {
    return this.prisma.searchProvider.count({ where: { creditExhaustedAt: { not: null } } });
  }

  async databaseSizeBytes(): Promise<number> {
    const rows = await this.prisma.$queryRaw<{ size: bigint }[]>(
      Prisma.sql`SELECT pg_database_size(current_database()) AS "size"`,
    );
    return Number(rows[0]?.size ?? 0n);
  }
}
