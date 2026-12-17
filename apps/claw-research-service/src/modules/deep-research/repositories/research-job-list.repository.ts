import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { DeepJobListPage, DeepJobListRow } from '../types/deep-research.types';
import type { ListDeepJobsDto } from '../dto/deep-job-list.dto';
import { jobListCountSql, jobListPageSql } from '../utilities/deep-job-list-query.utility';

/**
 * One owner's jobs, a page at a time. Reusable by an "all users" admin table: only the
 * owner scope in `jobListConditions` would change. Filters and search are built as
 * parameterised SQL; the rows are then read by id through the client.
 */
@Injectable()
export class ResearchJobListRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listPage(userId: string, query: ListDeepJobsDto): Promise<DeepJobListPage> {
    const found = await this.prisma.$queryRaw<DeepJobListRow[]>(jobListPageSql(userId, query));
    const total = found[0] === undefined ? await this.count(userId, query) : Number(found[0].total);
    if (found.length === 0) {
      return { rows: [], total };
    }
    const ids = found.map((row) => row.id);
    const rows = await this.prisma.researchJob.findMany({
      where: { id: { in: ids }, userId, deletedAt: null },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return {
      rows: ids.flatMap((id) => {
        const row = byId.get(id);
        return row === undefined ? [] : [row];
      }),
      total,
    };
  }

  /** Only asked when a page came back empty: a page past the end still reports the real total. */
  private async count(userId: string, query: ListDeepJobsDto): Promise<number> {
    if (query.page === 1) {
      return 0;
    }
    const rows = await this.prisma.$queryRaw<{ total: bigint }[]>(jobListCountSql(userId, query));
    return Number(rows[0]?.total ?? 0n);
  }
}
