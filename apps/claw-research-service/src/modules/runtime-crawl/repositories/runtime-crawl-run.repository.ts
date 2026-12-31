import { and, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { withoutNulDeep } from '../../../common/utilities/without-nul.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type RuntimeCrawlRun,
  type RuntimeCrawlRunCreateInput,
  type RuntimeCrawlRunUpdateInput,
  RuntimeCrawlStatus,
} from '../../../generated/prisma';
import type { RuntimeCrawlUsageSnapshot } from '../types/runtime-crawl.types';

@Injectable()
export class RuntimeCrawlRunRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: RuntimeCrawlRunCreateInput): Promise<RuntimeCrawlRun> {
    return this.prisma.orm.public.RuntimeCrawlRun.create(withoutNulDeep(data));
  }

  async update(id: string, data: RuntimeCrawlRunUpdateInput): Promise<RuntimeCrawlRun> {
    return this.prisma.orm.public.RuntimeCrawlRun.where({ id })
      .updateFirst(withoutNulDeep(data))
      .then((row) => requireRow(row, 'RuntimeCrawlRun'));
  }

  /** Owner-scoped: another user's id finds nothing. */
  async findOwned(id: string, userId: string): Promise<RuntimeCrawlRun | null> {
    return this.prisma.orm.public.RuntimeCrawlRun.where({ id, userId }).first();
  }

  async listByUser(userId: string, limit: number): Promise<RuntimeCrawlRun[]> {
    return this.prisma.orm.public.RuntimeCrawlRun.where({ userId })
      .orderBy((run) => run.startedAt.desc())
      .limit(limit)
      .all();
  }

  /**
   * What the caps are measured against. A RUNNING run counts its whole page
   * allowance (its pages are not known yet); a finished one counts what it read.
   * RUNNING rows older than `staleBefore` are dead runs and count for nothing.
   */
  async usageSince(
    userId: string,
    since: Date,
    staleBefore: Date,
  ): Promise<RuntimeCrawlUsageSnapshot> {
    const rows = await this.prisma.orm.public.RuntimeCrawlRun.where({ userId })
      .where((run) => run.startedAt.gte(since))
      .select('status', 'startedAt', 'maxPages', 'pagesFetched')
      .all();
    const live = rows.filter(
      (row) => row.status !== RuntimeCrawlStatus.RUNNING || row.startedAt >= staleBefore,
    );
    return {
      running: live.filter((row) => row.status === RuntimeCrawlStatus.RUNNING).length,
      runsToday: rows.length,
      pagesToday: live.reduce(
        (sum, row) =>
          sum + (row.status === RuntimeCrawlStatus.RUNNING ? row.maxPages : row.pagesFetched),
        0,
      ),
    };
  }

  /**
   * Retention purge. Never touches a RUNNING run; its pages go with it (FK
   * cascade). A finished run is aged by when it finished, falling back to when
   * it started for a row that never recorded a completion.
   */
  async deleteFinishedBefore(cutoff: Date): Promise<number> {
    const result = await this.prisma.orm.public.RuntimeCrawlRun.where((run) =>
      and(
        run.status.neq(RuntimeCrawlStatus.RUNNING),
        or(run.completedAt.lt(cutoff), and(run.completedAt.isNull(), run.startedAt.lt(cutoff))),
      ),
    ).deleteAndCount();
    return result;
  }

  /** Boot sweep: a RUNNING row that outlived its timeout died with its process. */
  async failStale(staleBefore: Date, errorCode: string, errorMessage: string): Promise<number> {
    const result = await this.prisma.orm.public.RuntimeCrawlRun.where({
      status: RuntimeCrawlStatus.RUNNING,
    })
      .where((run) => run.startedAt.lt(staleBefore))
      .updateAndCount({
        status: RuntimeCrawlStatus.FAILED,
        errorCode,
        errorMessage,
        completedAt: new Date(),
      });
    return result;
  }
}
