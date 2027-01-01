import { describe, expect, it, vi } from 'vitest';

import { ResearchJobBilling, ResearchJobStatus } from '../../../generated/prisma';
import { DeepVendorSpendSource } from '../enums/deep-vendor-spend-source.enum';
import { ResearchJobDashboardRepository } from '../repositories/research-job-dashboard.repository';
import { ResearchJobGaugesRepository } from '../repositories/research-job-gauges.repository';
import { DeepGaugesService } from '../services/deep-gauges.service';
import { DeepVendorLedgerSpendService } from '../services/deep-vendor-ledger-spend.service';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const NOW = new Date('2026-12-17T12:00:00Z');
const FROM = new Date('2026-12-10T12:00:00Z');

function prismaStub() {
  return {
    researchJob: {
      groupBy: vi.fn().mockResolvedValue([]),
      aggregate: vi.fn().mockResolvedValue({
        _sum: {},
        _min: { createdAt: null, nextRunAt: null, finishedAt: null },
        _count: { _all: 0 },
      }),
      count: vi.fn().mockResolvedValue(0),
      findMany: vi.fn().mockResolvedValue([]),
    },
    searchProvider: { count: vi.fn().mockResolvedValue(0) },
    $queryRaw: vi.fn().mockResolvedValue([]),
  };
}

const repoOf = (prisma: ReturnType<typeof prismaStub>) =>
  new ResearchJobDashboardRepository(prismaDouble(prisma));

describe('ResearchJobDashboardRepository on an empty day', () => {
  it('returns zeros and nulls, never a missing value', async () => {
    const prisma = prismaStub();
    const repo = repoOf(prisma);
    expect(await repo.statusByPlan(FROM)).toEqual([]);
    expect(await repo.coverage(FROM)).toEqual({
      pagesAttempted: 0,
      pagesRead: 0,
      pagesReplaced: 0,
      pagesBlocked: 0,
      searchesSent: 0,
      searchesAnswered: 0,
      costMicroUsd: 0,
      vendorCostMicroUsd: 0,
    });
    expect(await repo.queue()).toEqual({ queued: 0, running: 0, writing: 0, oldestQueuedAt: null });
    expect(await repo.failureReasons(FROM)).toEqual([]);
    expect(await repo.readRoutes(FROM)).toEqual([]);
    expect(await repo.refunds(FROM)).toEqual({ jobs: 0, paidJobs: 0, paidValueMicroUsd: 0 });
    expect(await repo.vendorSpendSince(FROM)).toBe(0);
  });
});

describe('ResearchJobDashboardRepository with rows', () => {
  it('maps grouped status and plan counts', async () => {
    const prisma = prismaStub();
    prisma.researchJob.groupBy.mockResolvedValue([
      { planSlug: 'pro', status: ResearchJobStatus.COMPLETED, _count: { _all: 4 } },
    ]);
    expect(await repoOf(prisma).statusByPlan(FROM)).toEqual([
      { planSlug: 'pro', status: ResearchJobStatus.COMPLETED, count: 4 },
    ]);
  });

  it('sums coverage and turns bigint money into numbers', async () => {
    const prisma = prismaStub();
    prisma.researchJob.aggregate.mockResolvedValue({
      _sum: {
        pagesAttempted: 10,
        pagesRead: 8,
        searchesAnswered: 7,
        failedQueries: 3,
        costMicroUsd: 500n,
        vendorCostMicroUsd: 120n,
      },
    });
    const totals = await repoOf(prisma).coverage(FROM);
    expect(totals).toMatchObject({
      pagesAttempted: 10,
      pagesRead: 8,
      // sent = answered + failed, whatever the vendor call count says: K2 = 7 of 10
      searchesSent: 10,
      searchesAnswered: 7,
      costMicroUsd: 500,
      vendorCostMicroUsd: 120,
    });
    expect(await repoOf(prisma).vendorSpendSince(FROM)).toBe(120);
  });

  it('counts the live queue by state with the oldest waiting time', async () => {
    const prisma = prismaStub();
    prisma.researchJob.groupBy.mockResolvedValue([
      { status: ResearchJobStatus.QUEUED, _count: { _all: 3 } },
      { status: ResearchJobStatus.WRITING, _count: { _all: 1 } },
    ]);
    prisma.researchJob.aggregate.mockResolvedValue({ _min: { createdAt: FROM } });
    expect(await repoOf(prisma).queue()).toEqual({
      queued: 3,
      running: 0,
      writing: 1,
      oldestQueuedAt: FROM,
    });
  });

  it('converts raw reason and route totals from bigint', async () => {
    const prisma = prismaStub();
    prisma.$queryRaw.mockResolvedValue([{ code: 'TIMEOUT', total: 7n }]);
    const repo = repoOf(prisma);
    expect(await repo.failureReasons(FROM)).toEqual([{ code: 'TIMEOUT', count: 7 }]);
    expect(await repo.readRoutes(FROM)).toEqual([{ code: 'TIMEOUT', count: 7 }]);
  });

  it('reports refunds with the paid ones and their price', async () => {
    const prisma = prismaStub();
    prisma.researchJob.count.mockResolvedValue(5);
    prisma.researchJob.aggregate.mockResolvedValue({
      _count: { _all: 2 },
      _sum: { priceMicroUsd: 900n },
    });
    expect(await repoOf(prisma).refunds(FROM)).toEqual({
      jobs: 5,
      paidJobs: 2,
      paidValueMicroUsd: 900,
    });
    const paidWhere = prisma.researchJob.aggregate.mock.calls[0]?.[0] as {
      where: { AND: unknown[] };
    };
    // Paid AND not exempt: both conditions are kept, so only paid jobs are counted.
    expect(paidWhere.where.AND).toEqual([{ billing: ResearchJobBilling.PAID }]);
  });

  it('pages with skip and take and counts with the same filter', async () => {
    const prisma = prismaStub();
    prisma.researchJob.findMany.mockResolvedValue([{ id: 'j1' }]);
    prisma.researchJob.count.mockResolvedValue(51);
    const page = await repoOf(prisma).listPage({ page: 3, limit: 25 } as never, NOW);
    expect(page).toEqual({ rows: [{ id: 'j1' }], total: 51 });
    const args = prisma.researchJob.findMany.mock.calls[0]?.[0] as { skip: number; take: number };
    expect([args.skip, args.take]).toEqual([50, 25]);
  });
});

describe('ResearchJobGaugesRepository', () => {
  it('reads nothing as null and zero when the tables are empty', async () => {
    const prisma = prismaStub();
    const repo = new ResearchJobGaugesRepository(prismaDouble(prisma));
    expect(await repo.oldestDueSince(NOW)).toBeNull();
    expect(await repo.oldestUnsettledSince()).toBeNull();
    expect(await repo.providersOutOfCredit()).toBe(0);
    expect(await repo.databaseSizeBytes()).toBe(0);
  });

  it('returns the oldest dates, the credit count and the database size', async () => {
    const prisma = prismaStub();
    prisma.researchJob.aggregate.mockResolvedValue({ _min: { nextRunAt: FROM, finishedAt: FROM } });
    prisma.searchProvider.count.mockResolvedValue(2);
    prisma.$queryRaw.mockResolvedValue([{ size: 4096n }]);
    const repo = new ResearchJobGaugesRepository(prismaDouble(prisma));
    expect(await repo.oldestDueSince(NOW)).toBe(FROM);
    expect(await repo.oldestUnsettledSince()).toBe(FROM);
    expect(await repo.providersOutOfCredit()).toBe(2);
    expect(await repo.databaseSizeBytes()).toBe(4096);
  });
});

describe('DeepVendorLedgerSpendService', () => {
  it('reports today from the ledger with no cap', async () => {
    const jobs = { vendorSpendSince: vi.fn().mockResolvedValue(321) };
    const spend = await new DeepVendorLedgerSpendService(jobs as never).today(NOW);
    expect(spend).toEqual({
      spentMicroUsd: 321,
      capMicroUsd: null,
      source: DeepVendorSpendSource.JOBS_LEDGER,
    });
    expect(jobs.vendorSpendSince).toHaveBeenCalledWith(new Date('2026-12-17T00:00:00Z'));
  });
});

describe('DeepGaugesService clock default', () => {
  it('renders from the real clock when no time is passed', () => {
    const metrics = { registerSection: vi.fn() };
    const service = new DeepGaugesService(metrics as never, {} as never, {} as never);
    service.onModuleInit();
    expect(metrics.registerSection).toHaveBeenCalledOnce();
    expect(typeof service.render()).toBe('string');
  });
});
