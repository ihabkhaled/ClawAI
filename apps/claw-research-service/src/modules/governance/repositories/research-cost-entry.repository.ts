import { Injectable } from '@nestjs/common';

import {
  RESEARCH_LEDGER_TX_MAX_WAIT_MS,
  RESEARCH_LEDGER_TX_TIMEOUT_MS,
} from '../../../common/constants/research-run-budget.constants';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { Prisma, ResearchCostOrigin, ResearchCostStatus } from '../../../generated/prisma';
import type {
  CloseRunEntry,
  DirectSpendEntry,
  MonthlyUsage,
  MonthlyUsageWindow,
  OpenRunDecision,
  OpenRunEntry,
} from '../types/research-governance.types';
import type { CostGroupRecord, CostRefCount } from '../types/research-cost-record.types';

@Injectable()
export class ResearchCostEntryRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createRun(entry: OpenRunEntry): Promise<void> {
    await this.prisma.researchCostEntry.create({ data: this.runData(entry) });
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
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${window.userId}, 0))`;
        const decision = decide(await this.usageOf(tx, window));
        await tx.researchCostEntry.create({ data: this.runData(decision.entry) });
        return decision.result;
      },
      { maxWait: RESEARCH_LEDGER_TX_MAX_WAIT_MS, timeout: RESEARCH_LEDGER_TX_TIMEOUT_MS },
    );
  }

  async closeRun(entry: CloseRunEntry): Promise<void> {
    await this.prisma.researchCostEntry.update({
      where: { ledgerKey: entry.ledgerKey },
      data: {
        status: entry.failed ? ResearchCostStatus.FAILED : ResearchCostStatus.COMPLETED,
        searchCalls: entry.searchCalls,
        platformCalls: entry.platformCalls,
        pageFetches: entry.pageFetches,
        pageExtracts: entry.pageExtracts,
        mediaSeconds: entry.mediaSeconds,
        // Added, not set: the claim comparison books its model cost on this row while it runs.
        costMicroUsd: { increment: BigInt(entry.costMicroUsd) },
        heldMicroUsd: BigInt(0),
        completedAt: entry.completedAt,
        ...(entry.releaseDeep ? { deep: false } : {}),
      },
    });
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
    await this.prisma.researchCostEntry.upsert({
      where: { ledgerKey: entry.ledgerKey },
      create: {
        ledgerKey: entry.ledgerKey,
        origin: ResearchCostOrigin.DIRECT,
        status: ResearchCostStatus.COMPLETED,
        userId: entry.userId,
        startedAt: entry.startedAt,
        costMicroUsd: BigInt(entry.costMicroUsd),
        ...counts,
      },
      update: {
        searchCalls: { increment: counts.searchCalls },
        platformCalls: { increment: counts.platformCalls },
        pageFetches: { increment: counts.pageFetches },
        pageExtracts: { increment: counts.pageExtracts },
        mediaSeconds: { increment: counts.mediaSeconds },
        costMicroUsd: { increment: BigInt(entry.costMicroUsd) },
      },
    });
  }

  async totalsSince(since: Date): Promise<CostGroupRecord> {
    const row = await this.prisma.researchCostEntry.aggregate({
      where: { startedAt: { gte: since } },
      _sum: this.sumFields(),
      _max: { startedAt: true },
    });
    return { ref: null, userId: null, sums: row._sum, lastAt: row._max.startedAt };
  }

  /** Runs and deep runs in the window. */
  async countRunsSince(since: Date, deepOnly: boolean): Promise<number> {
    return this.prisma.researchCostEntry.count({
      where: {
        startedAt: { gte: since },
        origin: ResearchCostOrigin.RUN,
        ...(deepOnly ? { deep: true } : {}),
      },
    });
  }

  async topUsers(since: Date, limit: number): Promise<CostGroupRecord[]> {
    const rows = await this.prisma.researchCostEntry.groupBy({
      by: ['userId'],
      where: { startedAt: { gte: since } },
      _sum: this.sumFields(),
      _max: { startedAt: true },
      orderBy: [{ _sum: { costMicroUsd: 'desc' } }, { _sum: { searchCalls: 'desc' } }],
      take: limit,
    });
    return rows.map((row) => ({
      ref: row.userId,
      userId: row.userId,
      sums: row._sum,
      lastAt: row._max.startedAt,
    }));
  }

  async topThreads(since: Date, limit: number): Promise<CostGroupRecord[]> {
    const rows = await this.prisma.researchCostEntry.groupBy({
      by: ['threadId', 'userId'],
      where: { startedAt: { gte: since }, threadId: { not: null } },
      _sum: this.sumFields(),
      _max: { startedAt: true },
      orderBy: [{ _sum: { costMicroUsd: 'desc' } }, { _sum: { searchCalls: 'desc' } }],
      take: limit,
    });
    return rows.map((row) => ({
      ref: row.threadId,
      userId: row.userId,
      sums: row._sum,
      lastAt: row._max.startedAt,
    }));
  }

  /** Runs with no chat thread, grouped by the caller's job reference. */
  async topJobs(since: Date, limit: number): Promise<CostGroupRecord[]> {
    const rows = await this.prisma.researchCostEntry.groupBy({
      by: ['jobRef', 'userId'],
      where: { startedAt: { gte: since }, threadId: null, jobRef: { not: null } },
      _sum: this.sumFields(),
      _max: { startedAt: true },
      orderBy: [{ _sum: { costMicroUsd: 'desc' } }, { _sum: { searchCalls: 'desc' } }],
      take: limit,
    });
    return rows.map((row) => ({
      ref: row.jobRef,
      userId: row.userId,
      sums: row._sum,
      lastAt: row._max.startedAt,
    }));
  }

  /** Run counts for the listed references of one column. */
  async runCountsByUser(
    since: Date,
    userIds: string[],
    deepOnly: boolean,
  ): Promise<CostRefCount[]> {
    const rows = await this.prisma.researchCostEntry.groupBy({
      by: ['userId'],
      where: { ...this.runFilter(since, deepOnly), userId: { in: userIds } },
      _count: { _all: true },
    });
    return rows.map((row) => ({ ref: row.userId, count: row._count._all }));
  }

  async runCountsByThread(
    since: Date,
    threadIds: string[],
    deepOnly: boolean,
  ): Promise<CostRefCount[]> {
    const rows = await this.prisma.researchCostEntry.groupBy({
      by: ['threadId'],
      where: { ...this.runFilter(since, deepOnly), threadId: { in: threadIds } },
      _count: { _all: true },
    });
    return rows.map((row) => ({ ref: row.threadId ?? '', count: row._count._all }));
  }

  async runCountsByJob(since: Date, jobRefs: string[], deepOnly: boolean): Promise<CostRefCount[]> {
    const rows = await this.prisma.researchCostEntry.groupBy({
      by: ['jobRef'],
      where: { ...this.runFilter(since, deepOnly), threadId: null, jobRef: { in: jobRefs } },
      _count: { _all: true },
    });
    return rows.map((row) => ({ ref: row.jobRef ?? '', count: row._count._all }));
  }

  async deleteStartedBefore(before: Date): Promise<number> {
    const removed = await this.prisma.researchCostEntry.deleteMany({
      where: { startedAt: { lt: before } },
    });
    return removed.count;
  }

  private async usageOf(
    tx: Prisma.TransactionClient,
    window: MonthlyUsageWindow,
  ): Promise<MonthlyUsage> {
    const inMonth = { userId: window.userId, startedAt: { gte: window.monthStart } };
    const deepRuns = await tx.researchCostEntry.count({ where: { ...inMonth, deep: true } });
    const spent = await tx.researchCostEntry.aggregate({
      where: inMonth,
      _sum: { costMicroUsd: true },
    });
    const held = await tx.researchCostEntry.aggregate({
      where: {
        userId: window.userId,
        status: ResearchCostStatus.RUNNING,
        startedAt: { gte: window.heldSince },
      },
      _sum: { heldMicroUsd: true },
    });
    return {
      deepRuns,
      spentMicroUsd: Number(spent._sum.costMicroUsd ?? 0),
      heldMicroUsd: Number(held._sum.heldMicroUsd ?? 0),
    };
  }

  private runData(entry: OpenRunEntry): Prisma.ResearchCostEntryCreateInput {
    return {
      ...entry,
      heldMicroUsd: BigInt(entry.heldMicroUsd),
      origin: ResearchCostOrigin.RUN,
      status: ResearchCostStatus.RUNNING,
    };
  }

  private runFilter(since: Date, deepOnly: boolean): Prisma.ResearchCostEntryWhereInput {
    return {
      startedAt: { gte: since },
      origin: ResearchCostOrigin.RUN,
      ...(deepOnly ? { deep: true } : {}),
    };
  }

  private sumFields(): {
    searchCalls: true;
    platformCalls: true;
    pageFetches: true;
    pageExtracts: true;
    costMicroUsd: true;
  } {
    return {
      searchCalls: true,
      platformCalls: true,
      pageFetches: true,
      pageExtracts: true,
      costMicroUsd: true,
    };
  }
}
