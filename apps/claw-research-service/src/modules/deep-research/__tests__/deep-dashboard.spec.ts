import { whereOf } from './deep-where';
import { describe, expect, it, vi } from 'vitest';

import {
  ResearchJobBilling,
  ResearchJobOrigin,
  ResearchJobRemoval,
  ResearchJobSize,
  ResearchJobStatus,
} from '../../../generated/prisma';
import { DeepVendorSpendSource } from '../enums/deep-vendor-spend-source.enum';
import { DeepDashboardService } from '../services/deep-dashboard.service';
import {
  adminJobSelect,
  adminJobWhere,
  refundedJobWhere,
} from '../utilities/deep-dashboard-query.utility';
import { removedByOwner } from '../utilities/deep-job-removal.utility';
import {
  endedShares,
  foldStatusCounts,
  ratio,
  toAdminJobRow,
  waitSeconds,
} from '../utilities/deep-dashboard.utility';
import { deepAdminJobsQuerySchema } from '../dto/deep-dashboard.dto';

const NOW = new Date('2026-12-17T12:00:00Z');
const FORBIDDEN = [
  'topic',
  'questions',
  'title',
  'focus',
  'report',
  'reportMarkdown',
  'researchPlan',
  'planState',
  'sources',
  'chatUserMessageId',
  'chatAssistantMessageId',
  'threadId',
  'leaseToken',
  'requestKey',
];

describe('admin job privacy', () => {
  it('selects no column that holds a question, a report or a source', () => {
    for (const key of FORBIDDEN) {
      expect(adminJobSelect).not.toContain(key);
    }
  });

  it('keeps the question text out of a row even when the stored job has it', () => {
    const stored = {
      id: 'j1',
      userId: 'u1',
      status: ResearchJobStatus.COMPLETED,
      stopReason: null,
      planSlug: 'pro',
      origin: ResearchJobOrigin.PAGE,
      size: ResearchJobSize.STANDARD,
      billing: ResearchJobBilling.PAID,
      language: 'en',
      stage: 'DONE',
      pagesAttempted: 10,
      pagesRead: 8,
      sourcesFound: 8,
      searchCalls: 4,
      queriesUsed: 4,
      activeMs: 1000,
      costMicroUsd: 5n,
      vendorCostMicroUsd: 3n,
      priceMicroUsd: 1_000_000n,
      deletedAt: null,
      removal: null,
      createdAt: NOW,
      finishedAt: NOW,
      topic: 'a secret question',
    };
    const text = JSON.stringify(toAdminJobRow(stored));
    expect(text).not.toContain('secret');
    expect(toAdminJobRow(stored)).toMatchObject({
      costMicroUsd: 5,
      priceMicroUsd: 1_000_000,
      removedByOwner: false,
    });
  });

  it.each([
    [null, true],
    [ResearchJobRemoval.OWNER, true],
    [ResearchJobRemoval.RETENTION, false],
    [ResearchJobRemoval.ACCOUNT, false],
  ])(
    'says the owner removed a hidden job only when that is why it is hidden (%s)',
    (removal, said) => {
      expect(removedByOwner({ deletedAt: NOW, removal })).toBe(said);
      expect(removedByOwner({ deletedAt: null, removal })).toBe(false);
    },
  );
});

describe('admin job filters', () => {
  const parse = (query: Record<string, string>) => deepAdminJobsQuerySchema.parse(query);

  it('looks back a fixed window when there is no search and no start date', async () => {
    const where = await whereOf(adminJobWhere(parse({}), NOW));
    expect(where['createdAt']).toEqual({ gte: new Date('2026-09-18T12:00:00Z') });
  });

  it('searches an exact job id or user id and does not cap the date for it', async () => {
    const where = await whereOf(adminJobWhere(parse({ q: 'abc' }), NOW));
    expect(where['OR']).toEqual([{ id: 'abc' }, { userId: 'abc' }]);
    expect(where['createdAt']).toBeUndefined();
  });

  it('applies status, plan and the date range as given', async () => {
    const where = await whereOf(
      adminJobWhere(
        parse({ status: 'FAILED', plan: 'team', from: '2026-12-01', to: '2026-12-10' }),
        NOW,
      ),
    );
    expect(where).toMatchObject({
      status: 'FAILED',
      planSlug: 'team',
      createdAt: { gte: new Date('2026-12-01'), lte: new Date('2026-12-10') },
    });
  });

  it('names a refund as a failed, report-less or never-started job that ever held something', async () => {
    const where = await whereOf(refundedJobWhere(NOW));
    expect(where['requestKey']).toEqual({ not: null });
    expect(where['billing']).toEqual({ not: 'EXEMPT' });
    expect(where['OR']).toHaveLength(4);
    // Under the rule with an accepted limit only a stop that was not the owner's goes back.
    expect((where['OR'] as unknown[])[3]).toEqual({
      status: 'CANCELLED',
      pricePolicyVersion: { gt: 1 },
      OR: [{ stopReason: null }, { stopReason: { not: 'CANCELLED_BY_USER' } }],
    });
  });
});

describe('dashboard maths', () => {
  it('has no ratio without a denominator and never passes 1', () => {
    expect(ratio(0, 0)).toBeNull();
    expect(ratio(3, 4)).toBe(0.75);
    expect(ratio(9, 4)).toBe(1);
  });

  it('folds statuses and plans, biggest plan first', () => {
    const folded = foldStatusCounts([
      { planSlug: 'pro', status: ResearchJobStatus.COMPLETED, count: 3 },
      { planSlug: 'pro', status: ResearchJobStatus.FAILED, count: 1 },
      { planSlug: null, status: ResearchJobStatus.QUEUED, count: 1 },
      { planSlug: 'team', status: ResearchJobStatus.COMPLETED_PARTIAL, count: 2 },
    ]);
    expect(folded.total).toBe(7);
    expect(folded.byStatus.COMPLETED).toBe(3);
    expect(folded.byPlan.map((plan) => plan.planSlug)).toEqual(['pro', 'team', null]);
  });

  it('leaves a cancel and the live jobs out of the success shares', () => {
    const folded = foldStatusCounts([
      { planSlug: 'pro', status: ResearchJobStatus.COMPLETED, count: 6 },
      { planSlug: 'pro', status: ResearchJobStatus.COMPLETED_PARTIAL, count: 2 },
      { planSlug: 'pro', status: ResearchJobStatus.FAILED, count: 2 },
      { planSlug: 'pro', status: ResearchJobStatus.CANCELLED, count: 50 },
      { planSlug: 'pro', status: ResearchJobStatus.RUNNING, count: 9 },
    ]);
    expect(endedShares(folded.byStatus)).toEqual({
      partialShare: 0.2,
      failedShare: 0.2,
      k3: 0.8,
    });
    expect(endedShares(foldStatusCounts([]).byStatus).k3).toBeNull();
  });

  it('measures the wait of the oldest waiting job', () => {
    expect(waitSeconds(null, NOW)).toBeNull();
    expect(waitSeconds(new Date('2026-12-17T11:58:00Z'), NOW)).toBe(120);
    expect(waitSeconds(new Date('2026-12-17T13:00:00Z'), NOW)).toBe(0);
  });
});

describe('DeepDashboardService', () => {
  const build = () => {
    const dashboard = {
      queue: vi.fn().mockResolvedValue({
        queued: 2,
        running: 1,
        writing: 0,
        oldestQueuedAt: new Date('2026-12-17T11:00:00Z'),
      }),
      statusByPlan: vi.fn().mockResolvedValue([
        { planSlug: 'pro', status: ResearchJobStatus.COMPLETED, count: 9 },
        { planSlug: 'pro', status: ResearchJobStatus.FAILED, count: 1 },
      ]),
      coverage: vi.fn().mockResolvedValue({
        pagesAttempted: 100,
        pagesRead: 90,
        pagesReplaced: 5,
        pagesBlocked: 2,
        searchesSent: 50,
        searchesAnswered: 49,
        costMicroUsd: 700,
        vendorCostMicroUsd: 300,
      }),
      failureReasons: vi.fn().mockResolvedValue([{ code: 'TIMEOUT', count: 4 }]),
      readRoutes: vi.fn().mockResolvedValue([{ code: 'LIVE', count: 80 }]),
      refunds: vi.fn().mockResolvedValue({ jobs: 2, paidJobs: 1, paidValueMicroUsd: 1_000_000 }),
      listPage: vi.fn().mockResolvedValue({ rows: [], total: 0 }),
    };
    const jobs = {
      adminUsage: vi
        .fn()
        .mockResolvedValue({ activeJobs: 1, queuedJobs: 2, jobsToday: 7, monthCostMicroUsd: 12 }),
    };
    const settings = {
      current: vi.fn().mockResolvedValue({
        settings: { enabled: true, platformJobsPerDay: 10, platformMonthlyBudgetMicroUsd: null },
        plans: [],
      }),
    };
    const spend = {
      today: vi.fn().mockResolvedValue({
        spentMicroUsd: 300,
        capMicroUsd: null,
        source: DeepVendorSpendSource.JOBS_LEDGER,
      }),
    };
    const service = new DeepDashboardService(
      dashboard as never,
      jobs as never,
      settings as never,
      spend,
    );
    return { service, dashboard };
  };

  it('builds the overview from the window and the live queue', async () => {
    const { service, dashboard } = build();
    const overview = await service.overview({ days: 7 }, NOW);
    expect(dashboard.statusByPlan).toHaveBeenCalledWith(new Date('2026-12-10T12:00:00Z'));
    expect(overview.queue).toEqual({
      queued: 2,
      running: 1,
      writing: 0,
      oldestQueuedWaitSeconds: 3600,
    });
    expect(overview.measures).toMatchObject({
      k1PageSuccess: 0.9,
      k2SearchSuccess: 0.98,
      k3JobSuccess: 0.9,
    });
    expect(overview.jobs).toMatchObject({ total: 10, failedShare: 0.1, partialShare: 0 });
    expect(overview.switches).toMatchObject({
      enabled: true,
      jobsToday: 7,
      platformJobsPerDay: 10,
    });
    expect(overview.spend.vendorToday.capMicroUsd).toBeNull();
    expect(overview.refunds).toEqual({ jobs: 2, paidJobs: 1, paidValueMicroUsd: 1_000_000 });
  });

  it('pages the table and reports the page count, at least one', async () => {
    const { service, dashboard } = build();
    dashboard.listPage.mockResolvedValueOnce({ rows: [], total: 101 });
    const page = await service.listJobs(deepAdminJobsQuerySchema.parse({ limit: '25' }), NOW);
    expect(page.meta).toEqual({ total: 101, page: 1, limit: 25, totalPages: 5 });
    expect((await service.listJobs(deepAdminJobsQuerySchema.parse({}), NOW)).meta.totalPages).toBe(
      1,
    );
  });
});
