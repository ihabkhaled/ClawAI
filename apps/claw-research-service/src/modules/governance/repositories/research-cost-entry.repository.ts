import { param } from '@prisma/orm-postgres/runtime';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { RESEARCH_LEDGER_TX_TIMEOUT_MS } from '../../../common/constants/research-run-budget.constants';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type ResearchCostEntryCreateInput,
  ResearchCostOrigin,
  ResearchCostStatus,
} from '../../../generated/prisma';
import type { PrismaModels, PrismaSession } from '../../../generated/prisma/client';
import type {
  CloseRunEntry,
  DirectSpendEntry,
  MonthlyUsage,
  MonthlyUsageWindow,
  OpenRunDecision,
  OpenRunEntry,
} from '../types/research-governance.types';
import type { CostGroupRecord, CostRefCount } from '../types/research-cost-record.types';
import { COST_GROUP_COLUMNS, emptyCostGroup, toCostGroup } from '../utilities/cost-group.utility';

@Injectable()
export class ResearchCostEntryRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createRun(entry: OpenRunEntry): Promise<void> {
    await this.prisma.orm.public.ResearchCostEntry.create(this.runData(entry));
  }

  /**
   * Reads the user's month, lets the caller decide, and writes the run's row, all
   * under one transaction-scoped advisory lock on the user: two runs started
   * together cannot both take the last deep run or the last of the budget.
   */
  async openRunLocked<T>(
    window: MonthlyUsageWindow,
    decide: (usage: MonthlyUsage) => OpenRunDecision<T>,
  ): Promise<T> {
    return this.prisma.transaction(
      async (tx) => {
        await tx.execute(
          tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${window.userId}, 0))`
            .affectedCount()
            .build(),
        );
        const decision = decide(await this.usageOf(tx, window));
        await tx.orm.public.ResearchCostEntry.create(this.runData(decision.entry));
        return decision.result;
      },
      { timeout: RESEARCH_LEDGER_TX_TIMEOUT_MS },
    );
  }

  async closeRun(entry: CloseRunEntry): Promise<void> {
    requireRow(
      await this.prisma.orm.public.ResearchCostEntry.where({
        ledgerKey: entry.ledgerKey,
      }).updateFirst((row, { fns }) => ({
        status: entry.failed ? ResearchCostStatus.FAILED : ResearchCostStatus.COMPLETED,
        searchCalls: entry.searchCalls,
        platformCalls: entry.platformCalls,
        pageFetches: entry.pageFetches,
        pageExtracts: entry.pageExtracts,
        mediaSeconds: entry.mediaSeconds,
        costMicroUsd: fns.raw`${row.costMicroUsd} + ${BigInt(entry.costMicroUsd)}`.returns(
          'pg/int8@1',
        ),
        heldMicroUsd: BigInt(0),
        completedAt: entry.completedAt,
        ...(entry.releaseDeep ? { deep: false } : {}),
      })),
      'ResearchCostEntry',
    );
  }

  /** One row per user per UTC day for calls made outside a research run; counters add up. */
  async addDirect(entry: DirectSpendEntry): Promise<void> {
    const counts = {
      searchCalls: entry.searchCalls,
      platformCalls: entry.platformCalls,
      pageFetches: entry.pageFetches,
      pageExtracts: entry.pageExtracts,
      mediaSeconds: entry.mediaSeconds,
    };
    await this.prisma.transaction(async (tx) => {
      // Insert first, so two first calls of a day cannot both try to create the row.
      const created = await tx.orm.public.ResearchCostEntry.createAndCount(
        [
          {
            ledgerKey: entry.ledgerKey,
            origin: ResearchCostOrigin.DIRECT,
            status: ResearchCostStatus.COMPLETED,
            userId: entry.userId,
            startedAt: entry.startedAt,
            costMicroUsd: BigInt(entry.costMicroUsd),
            ...counts,
          },
        ],
        { onConflict: 'skip' },
      );
      if (created > 0) {
        return;
      }
      await tx.orm.public.ResearchCostEntry.where({ ledgerKey: entry.ledgerKey }).updateAndCount(
        (row, { fns }) => ({
          searchCalls: fns.raw`${row.searchCalls} + ${counts.searchCalls}`.returns('pg/int4@1'),
          platformCalls: fns.raw`${row.platformCalls} + ${counts.platformCalls}`.returns(
            'pg/int4@1',
          ),
          pageFetches: fns.raw`${row.pageFetches} + ${counts.pageFetches}`.returns('pg/int4@1'),
          pageExtracts: fns.raw`${row.pageExtracts} + ${counts.pageExtracts}`.returns('pg/int4@1'),
          mediaSeconds: fns.raw`${row.mediaSeconds} + ${counts.mediaSeconds}`.returns('pg/int4@1'),
          costMicroUsd: fns.raw`${row.costMicroUsd} + ${BigInt(entry.costMicroUsd)}`.returns(
            'pg/int8@1',
          ),
        }),
      );
    });
  }

  async totalsSince(since: Date): Promise<CostGroupRecord> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
        SELECT NULL::text AS "ref", NULL::text AS "userId",
               SUM("searchCalls")::bigint AS "searchCalls",
               SUM("platformCalls")::bigint AS "platformCalls",
               SUM("pageFetches")::bigint AS "pageFetches",
               SUM("pageExtracts")::bigint AS "pageExtracts",
               SUM("costMicroUsd")::bigint AS "costMicroUsd",
               MAX("startedAt") AS "lastAt"
        FROM "research_cost_entries"
        WHERE "startedAt" >= ${param(since, { codecId: 'pg/timestamp-date@1' })}
      `
        .returnsRow(COST_GROUP_COLUMNS)
        .build(),
    );
    const [row] = rows.map(toCostGroup);
    return row ?? emptyCostGroup();
  }

  /** Runs and deep runs in the window. */
  async countRunsSince(since: Date, deepOnly: boolean): Promise<number> {
    return this.prisma.orm.public.ResearchCostEntry.where({ origin: ResearchCostOrigin.RUN })
      .where((entry) => entry.startedAt.gte(since))
      .with((query) => (deepOnly ? query.where({ deep: true }) : query))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async topUsers(since: Date, limit: number): Promise<CostGroupRecord[]> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
        SELECT "userId" AS "ref", "userId" AS "userId",
               SUM("searchCalls")::bigint AS "searchCalls",
               SUM("platformCalls")::bigint AS "platformCalls",
               SUM("pageFetches")::bigint AS "pageFetches",
               SUM("pageExtracts")::bigint AS "pageExtracts",
               SUM("costMicroUsd")::bigint AS "costMicroUsd",
               MAX("startedAt") AS "lastAt"
        FROM "research_cost_entries"
        WHERE "startedAt" >= ${param(since, { codecId: 'pg/timestamp-date@1' })}
        GROUP BY "userId"
        ORDER BY SUM("costMicroUsd") DESC, SUM("searchCalls") DESC
        LIMIT ${limit}
      `
        .returnsRow(COST_GROUP_COLUMNS)
        .build(),
    );
    return rows.map(toCostGroup);
  }

  async topThreads(since: Date, limit: number): Promise<CostGroupRecord[]> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
        SELECT "threadId" AS "ref", "userId" AS "userId",
               SUM("searchCalls")::bigint AS "searchCalls",
               SUM("platformCalls")::bigint AS "platformCalls",
               SUM("pageFetches")::bigint AS "pageFetches",
               SUM("pageExtracts")::bigint AS "pageExtracts",
               SUM("costMicroUsd")::bigint AS "costMicroUsd",
               MAX("startedAt") AS "lastAt"
        FROM "research_cost_entries"
        WHERE "startedAt" >= ${param(since, { codecId: 'pg/timestamp-date@1' })} AND "threadId" IS NOT NULL
        GROUP BY "threadId", "userId"
        ORDER BY SUM("costMicroUsd") DESC, SUM("searchCalls") DESC
        LIMIT ${limit}
      `
        .returnsRow(COST_GROUP_COLUMNS)
        .build(),
    );
    return rows.map(toCostGroup);
  }

  /** Runs with no chat thread, grouped by the caller's job reference. */
  async topJobs(since: Date, limit: number): Promise<CostGroupRecord[]> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
        SELECT "jobRef" AS "ref", "userId" AS "userId",
               SUM("searchCalls")::bigint AS "searchCalls",
               SUM("platformCalls")::bigint AS "platformCalls",
               SUM("pageFetches")::bigint AS "pageFetches",
               SUM("pageExtracts")::bigint AS "pageExtracts",
               SUM("costMicroUsd")::bigint AS "costMicroUsd",
               MAX("startedAt") AS "lastAt"
        FROM "research_cost_entries"
        WHERE "startedAt" >= ${param(since, { codecId: 'pg/timestamp-date@1' })} AND "threadId" IS NULL AND "jobRef" IS NOT NULL
        GROUP BY "jobRef", "userId"
        ORDER BY SUM("costMicroUsd") DESC, SUM("searchCalls") DESC
        LIMIT ${limit}
      `
        .returnsRow(COST_GROUP_COLUMNS)
        .build(),
    );
    return rows.map(toCostGroup);
  }

  /** Run counts for the listed references of one column. */
  async runCountsByUser(
    since: Date,
    userIds: string[],
    deepOnly: boolean,
  ): Promise<CostRefCount[]> {
    const rows = await this.runs(since, deepOnly)
      .where((entry) => entry.userId.in(userIds))
      .groupBy('userId')
      .aggregate((agg) => ({ count: agg.count() }));
    return rows.map((row) => ({ ref: row.userId, count: row.count }));
  }

  async runCountsByThread(
    since: Date,
    threadIds: string[],
    deepOnly: boolean,
  ): Promise<CostRefCount[]> {
    const rows = await this.runs(since, deepOnly)
      .where((entry) => entry.threadId.in(threadIds))
      .groupBy('threadId')
      .aggregate((agg) => ({ count: agg.count() }));
    return rows.map((row) => ({ ref: row.threadId ?? '', count: row.count }));
  }

  async runCountsByJob(since: Date, jobRefs: string[], deepOnly: boolean): Promise<CostRefCount[]> {
    const rows = await this.runs(since, deepOnly)
      .where((entry) => entry.threadId.isNull())
      .where((entry) => entry.jobRef.in(jobRefs))
      .groupBy('jobRef')
      .aggregate((agg) => ({ count: agg.count() }));
    return rows.map((row) => ({ ref: row.jobRef ?? '', count: row.count }));
  }

  async deleteStartedBefore(before: Date): Promise<number> {
    const removed = await this.prisma.orm.public.ResearchCostEntry.where((entry) =>
      entry.startedAt.lt(before),
    ).deleteAndCount();
    return removed;
  }

  private async usageOf(tx: PrismaSession, window: MonthlyUsageWindow): Promise<MonthlyUsage> {
    const inMonth = tx.orm.public.ResearchCostEntry.where({ userId: window.userId }).where(
      (entry) => entry.startedAt.gte(window.monthStart),
    );
    const { deepRuns } = await inMonth
      .where({ deep: true })
      .aggregate((agg) => ({ deepRuns: agg.count() }));
    const spent = await inMonth.aggregate((agg) => ({
      sumCostMicroUsd: agg.sum('costMicroUsd'),
    }));
    const held = await tx.orm.public.ResearchCostEntry.where({
      userId: window.userId,
      status: ResearchCostStatus.RUNNING,
    })
      .where((entry) => entry.startedAt.gte(window.heldSince))
      .aggregate((agg) => ({ sumHeldMicroUsd: agg.sum('heldMicroUsd') }));
    return {
      deepRuns,
      spentMicroUsd: Number(spent.sumCostMicroUsd ?? 0),
      heldMicroUsd: Number(held.sumHeldMicroUsd ?? 0),
    };
  }

  private runData(entry: OpenRunEntry): ResearchCostEntryCreateInput {
    return {
      ...entry,
      heldMicroUsd: BigInt(entry.heldMicroUsd),
      origin: ResearchCostOrigin.RUN,
      status: ResearchCostStatus.RUNNING,
    };
  }

  private runs(since: Date, deepOnly: boolean): PrismaModels['ResearchCostEntry'] {
    return this.prisma.orm.public.ResearchCostEntry.where({ origin: ResearchCostOrigin.RUN })
      .where((entry) => entry.startedAt.gte(since))
      .with((query) => deepOnly && query.where({ deep: true }));
  }
}
