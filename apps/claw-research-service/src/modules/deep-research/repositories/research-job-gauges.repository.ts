import { Injectable } from '@nestjs/common';

import { Prisma, ResearchJobBilling, ResearchJobStatus } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { dueJob } from '../utilities/deep-job-queries.utility';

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

  /** `finishedAt` of the oldest ended job that still owes auth-service its settlement (not exempt, has a key). */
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
      },
      _min: { finishedAt: true },
    });
    return row._min.finishedAt;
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
