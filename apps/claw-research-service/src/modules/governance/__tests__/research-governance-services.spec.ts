import { vi } from 'vitest';

import { Prisma } from '../../../generated/prisma';
import { ResearchCostGroupBy } from '../enums/research-cost-group-by.enum';
import { PLAN_LIMIT_SEED } from '../constants/research-governance.constants';
import { ResearchCostReportService } from '../services/research-cost-report.service';
import { ResearchGovernanceBootstrapService } from '../services/research-governance-bootstrap.service';
import { ResearchGovernanceSettingsService } from '../services/research-governance-settings.service';
import { ResearchProviderHealthReportService } from '../services/research-provider-health-report.service';
import { hasAnyPrice, worstCaseRunCost } from '../utilities/spend-cost.utility';
import { reportSince } from '../utilities/cost-report.utility';
import { configRow, planRow } from './governance-harness';
import type { CostGroupRecord } from '../types/research-cost-record.types';

const sums = (searchCalls: number, cost: bigint | null) => ({
  searchCalls,
  platformCalls: 0,
  pageFetches: 1,
  pageExtracts: null,
  costMicroUsd: cost,
});

const record = (ref: string, userId: string, searches: number, cost: bigint): CostGroupRecord => ({
  ref,
  userId,
  sums: sums(searches, cost),
  lastAt: new Date('2026-11-30T10:00:00Z'),
});

const reportEntries = () => ({
  totalsSince: vi.fn(async () => ({ ref: null, userId: null, sums: sums(7, 900n), lastAt: null })),
  countRunsSince: vi.fn(async (_since: Date, deep: boolean) => (deep ? 1 : 4)),
  topUsers: vi.fn(async () => [record('u1', 'u1', 5, 700n)]),
  topThreads: vi.fn(async () => [record('thread-a', 'u1', 1, 100n)]),
  topJobs: vi.fn(async () => [record('job-9', 'u2', 3, 800n)]),
  runCountsByUser: vi.fn(async (_s: Date, _ids: string[], deep: boolean) => [
    { ref: 'u1', count: deep ? 1 : 3 },
  ]),
  runCountsByThread: vi.fn(async () => [{ ref: 'thread-a', count: 2 }]),
  runCountsByJob: vi.fn(async () => []),
});

const settingsWith = (row: ReturnType<typeof configRow> | null) =>
  new ResearchGovernanceSettingsService(
    { find: vi.fn(async () => row), upsert: vi.fn() } as never,
    { list: vi.fn(async () => [planRow()]) } as never,
  );

describe('ResearchCostReportService', () => {
  it('reports per user, with run and deep-run counts', async () => {
    const entries = reportEntries();
    const service = new ResearchCostReportService(entries as never, settingsWith(configRow()));

    const report = await service.report({ days: 7, limit: 10, groupBy: ResearchCostGroupBy.USER });

    expect(report.totals).toMatchObject({
      searchCalls: 7,
      costMicroUsd: 900,
      runs: 4,
      deepRuns: 1,
    });
    expect(report.pricesSet).toBe(true);
    expect(report.users).toEqual([
      expect.objectContaining({ userId: 'u1', runs: 3, deepRuns: 1, costMicroUsd: 700 }),
    ]);
    expect(report.threads).toEqual([]);
    expect(entries.topThreads).not.toHaveBeenCalled();
  });

  it('merges chat threads and background jobs, dearest first, and says when no price is set', async () => {
    const entries = reportEntries();
    const service = new ResearchCostReportService(entries as never, settingsWith(null));

    const report = await service.report({ days: 1, limit: 1, groupBy: ResearchCostGroupBy.THREAD });

    expect(report.pricesSet).toBe(false);
    expect(report.threads).toEqual([
      expect.objectContaining({ refKind: 'JOB', ref: 'job-9', userId: 'u2', runs: 0 }),
    ]);
    expect(entries.topUsers).not.toHaveBeenCalled();
  });

  it('counts whole UTC days, today included', () => {
    const now = new Date('2026-12-01T15:30:00Z');

    expect(reportSince(1, now).toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(reportSince(30, now).toISOString()).toBe('2026-11-02T00:00:00.000Z');
  });
});

describe('ResearchProviderHealthReportService', () => {
  it('reports counters, the failure rate and the breaker, and no secret or base URL', async () => {
    const provider = (id: string, name: string) => ({
      id,
      name,
      kind: 'SERPAPI',
      enabled: true,
      status: 'ACTIVE',
      baseUrl: 'https://private.example/api',
      encryptedSecret: 'sealed',
    });
    const service = new ResearchProviderHealthReportService(
      { list: vi.fn(async () => [provider('a', 'Google'), provider('b', 'Idle')]) } as never,
      {
        snapshotCounters: () => ({ Google: { ok: 1, failed: 2, timeout: 1, skipped: 6 } }),
        isOpen: (id: string) => id === 'a',
      } as never,
    );

    const report = await service.report();

    expect(report.providers).toEqual([
      expect.objectContaining({ name: 'Google', breakerOpen: true, failureRate: 0.75 }),
      expect.objectContaining({ name: 'Idle', breakerOpen: false, failureRate: null, ok: 0 }),
    ]);
    expect(JSON.stringify(report)).not.toMatch(/private\.example|sealed|baseUrl|encryptedSecret/u);
    expect(Date.parse(report.since)).toBeLessThanOrEqual(Date.now());
  });
});

describe('ResearchGovernanceSettingsService writes', () => {
  const stores = () => {
    const configs = { find: vi.fn(async () => configRow()), upsert: vi.fn() };
    const plans = { list: vi.fn(async () => [planRow()]), upsert: vi.fn(), remove: vi.fn() };
    return {
      configs,
      plans,
      service: new ResearchGovernanceSettingsService(configs as never, plans as never),
    };
  };

  it('saves only the fields sent and records who saved them', async () => {
    const { service, configs } = stores();

    await service.update({ level5Enabled: true }, 'admin-1');

    expect(configs.upsert).toHaveBeenCalledWith({ level5Enabled: true, updatedBy: 'admin-1' });
  });

  it('persists the platform content switch', async () => {
    const { service, configs } = stores();

    await service.update({ platformContentEnabled: false }, 'admin-1');

    expect(configs.upsert).toHaveBeenCalledWith({
      platformContentEnabled: false,
      updatedBy: 'admin-1',
    });
  });

  it('puts the built-in depth table back with a database null', async () => {
    const { service, configs } = stores();

    await service.update({ levelBudgets: null }, 'admin-1');

    expect(configs.upsert).toHaveBeenCalledWith({
      levelBudgets: Prisma.DbNull,
      updatedBy: 'admin-1',
    });
  });

  it('stores a plan budget as a whole number of micro-USD and re-reads at once', async () => {
    const { service, plans } = stores();
    await service.current();

    await service.savePlan(
      'pro',
      { maxDepth: 4, monthlyDeepRuns: 2, monthlyBudgetMicroUsd: 5_000_000 },
      'admin-1',
    );
    await service.removePlan('pro', 'admin-1');
    await service.current();

    expect(plans.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ planSlug: 'pro', monthlyBudgetMicroUsd: 5_000_000n }),
    );
    expect(plans.remove).toHaveBeenCalledWith('pro');
    expect(plans.list.mock.calls.length).toBeGreaterThanOrEqual(4);
  });

  it('gives no plan rows, so no deep level, while the settings cannot be read', async () => {
    const service = new ResearchGovernanceSettingsService(
      { find: vi.fn(async () => Promise.reject(new Error('db down'))) } as never,
      { list: vi.fn(async () => [planRow()]) } as never,
    );

    await expect(service.current()).resolves.toMatchObject({
      plans: [],
      settings: { level5Enabled: false, fallbackMaxDepth: 3 },
    });
  });
});

describe('ResearchGovernanceBootstrapService', () => {
  it("seeds the owner's plan caps create-if-missing and sweeps old cost rows", async () => {
    const plans = { createMissing: vi.fn(async () => 6) };
    const entries = { deleteStartedBefore: vi.fn(async () => 2) };
    const service = new ResearchGovernanceBootstrapService(plans as never, entries as never);

    await service.onApplicationBootstrap();
    service.onModuleDestroy();
    service.onModuleDestroy();

    expect(plans.createMissing).toHaveBeenCalledWith(
      PLAN_LIMIT_SEED.map(({ planSlug, maxDepth, monthlyDeepRuns, monthlyMediaMinutes }) => ({
        planSlug,
        maxDepth,
        monthlyDeepRuns,
        monthlyMediaMinutes,
      })),
    );
    expect(
      Object.fromEntries(PLAN_LIMIT_SEED.map((plan) => [plan.planSlug, plan.maxDepth])),
    ).toEqual({ free: 3, starter: 3, plus: 4, pro: 4, team: 5, scale: 5 });
    expect(entries.deleteStartedBefore).toHaveBeenCalledTimes(1);
  });

  it('boots when the seed or the sweep fails', async () => {
    const failing = vi.fn(async () => Promise.reject(new Error('db down')));
    const service = new ResearchGovernanceBootstrapService(
      { createMissing: failing } as never,
      { deleteStartedBefore: failing } as never,
    );

    await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
    service.onModuleDestroy();
  });
});

describe('the upper estimate of a deep run', () => {
  const level = { queries: 10, pages: 16 };

  it('prices every query on every priced provider, the Google pages and every page', () => {
    const prices = {
      search: { SERPAPI: 100, TAVILY: 10 },
      platformCall: 1,
      pageFetch: 2,
      pageExtract: 1,
    };

    // 10 x 110 + 3 Google pages x 100 + 12 platform calls + (16 + 6 pasted) x 3
    // + 2 caption files x 2 (fetched on top of the page budget, never extracted)
    expect(worstCaseRunCost(4, level, prices)).toBe(1100 + 300 + 12 + 66 + 4);
    expect(hasAnyPrice(prices)).toBe(true);
    expect(hasAnyPrice({ search: {}, platformCall: 0, pageFetch: 0, pageExtract: 0 })).toBe(false);
  });
});
