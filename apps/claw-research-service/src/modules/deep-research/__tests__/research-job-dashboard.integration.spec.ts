import { requireRow } from '@claw/shared-utilities';
import { all } from '@prisma/orm-postgres/orm-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  ResearchJobBilling,
  ResearchJobStatus,
  ResearchReadRoute,
} from '../../../generated/prisma';
import { createPrismaDatabase, type PrismaDatabase } from '../../../generated/prisma/client';
import { deepAdminJobsQuerySchema } from '../dto/deep-dashboard.dto';
import { DeepResearchSettlement } from '@claw/shared-types';

import { settlementOf } from '../utilities/deep-job-settlement.utility';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepVendorLedgerSpendService } from '../services/deep-vendor-ledger-spend.service';
import { toAdminJobRow } from '../utilities/deep-dashboard.utility';
import { ResearchJobGaugesRepository } from '../repositories/research-job-gauges.repository';
import { ResearchJobDashboardRepository } from '../repositories/research-job-dashboard.repository';
import type { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

/**
 * The dashboard reads against a REAL PostgreSQL that has the research migrations applied. Skipped unless
 * `DEEP_DASHBOARD_TEST_DATABASE_URL` points at a throwaway database holding made-up data:
 *   docker run -d -p 55477:5432 -e POSTGRES_PASSWORD=throwaway postgres:16
 *   RESEARCH_DATABASE_URL=... npx prisma migrate deploy
 */
const URL = process.env['DEEP_DASHBOARD_TEST_DATABASE_URL'];
const PREFIX = 'dd-';
const NOW = new Date();
const hoursAgo = (hours: number): Date => new Date(NOW.getTime() - hours * 3_600_000);

describe.skipIf(URL === undefined)('ResearchJobDashboardRepository against PostgreSQL', () => {
  let prisma: PrismaDatabase;
  let repo: ResearchJobDashboardRepository;

  const base = {
    maxQueries: 10,
    maxPages: 10,
    maxMinutes: 10,
    planState: {},
    expiresAt: new Date(NOW.getTime() + 86_400_000),
  };

  beforeAll(async () => {
    // The suite empties the jobs table: it refuses any database that is not marked throwaway.
    if (!(URL ?? '').includes('throwaway')) {
      throw new Error('DEEP_DASHBOARD_TEST_DATABASE_URL must be a throwaway database');
    }
    prisma = createPrismaDatabase(URL ?? '');
    repo = new ResearchJobDashboardRepository(prisma as unknown as PrismaService);
    await prisma.orm.public.ResearchJob.where(all()).deleteAndCount();
    const rows = [
      {
        n: 1,
        status: ResearchJobStatus.COMPLETED,
        plan: 'pro',
        billing: ResearchJobBilling.PAID,
        sources: 5,
        queries: 4,
        price: 1_000_000n,
        key: 'k1',
      },
      {
        n: 2,
        status: ResearchJobStatus.COMPLETED_PARTIAL,
        plan: 'pro',
        billing: ResearchJobBilling.INCLUDED,
        sources: 0,
        queries: 4,
        price: 0n,
        key: 'k2',
      },
      {
        n: 3,
        status: ResearchJobStatus.FAILED,
        plan: 'team',
        billing: ResearchJobBilling.PAID,
        sources: 0,
        queries: 2,
        price: 1_000_000n,
        key: 'k3',
      },
      {
        n: 4,
        status: ResearchJobStatus.CANCELLED,
        plan: 'team',
        billing: ResearchJobBilling.INCLUDED,
        sources: 0,
        queries: 0,
        price: 0n,
        key: 'k4',
      },
      {
        n: 5,
        status: ResearchJobStatus.CANCELLED,
        plan: 'team',
        billing: ResearchJobBilling.INCLUDED,
        sources: 1,
        queries: 3,
        price: 0n,
        key: 'k5',
      },
      {
        n: 6,
        status: ResearchJobStatus.FAILED,
        plan: 'pro',
        billing: ResearchJobBilling.EXEMPT,
        sources: 0,
        queries: 2,
        price: 0n,
        key: 'k6',
      },
      {
        n: 7,
        status: ResearchJobStatus.QUEUED,
        plan: 'pro',
        billing: ResearchJobBilling.INCLUDED,
        sources: 0,
        queries: 0,
        price: 0n,
        key: 'k7',
      },
      {
        n: 8,
        status: ResearchJobStatus.RUNNING,
        plan: 'pro',
        billing: ResearchJobBilling.INCLUDED,
        sources: 0,
        queries: 1,
        price: 0n,
        key: 'k8',
      },
    ];
    await prisma.orm.public.ResearchJob.createAndCount(
      rows.map((row) => ({
        ...base,
        id: `${PREFIX}${String(row.n)}`,
        runId: `${PREFIX}run-${String(row.n)}`,
        userId: row.n % 2 === 0 ? 'dd-user-b' : 'dd-user-a',
        topic: `a private question number ${String(row.n)}`,
        status: row.status,
        planSlug: row.plan,
        billing: row.billing,
        sourcesFound: row.sources,
        queriesUsed: row.queries,
        priceMicroUsd: row.price,
        requestKey: row.key,
        reportMarkdown: row.n === 1 ? 'a made-up report' : null,
        pagesAttempted: 10,
        pagesRead: 8,
        searchCalls: 5,
        searchesAnswered: 4,
        vendorCostMicroUsd: 100n,
        costMicroUsd: 250n,
        createdAt: hoursAgo(row.n),
      })),
    );
    await prisma.orm.public.ResearchJob.create({
      ...base,
      id: `${PREFIX}old`,
      runId: `${PREFIX}run-old`,
      userId: 'dd-user-a',
      topic: 'old',
      createdAt: hoursAgo(24 * 200),
      requestKey: 'kold',
      status: ResearchJobStatus.COMPLETED,
    });
    for (const data of [
      {
        jobId: `${PREFIX}1`,
        url: 'https://a.example/1',
        canonicalKey: 'a1',
        host: 'a.example',
        snippet: 's',
        query: 'q',
        fetched: true,
        readRoute: ResearchReadRoute.LIVE,
      },
      {
        jobId: `${PREFIX}1`,
        url: 'https://a.example/2',
        canonicalKey: 'a2',
        host: 'a.example',
        snippet: 's',
        query: 'q',
        fetched: true,
        readRoute: ResearchReadRoute.FEED,
      },
      {
        jobId: `${PREFIX}1`,
        url: 'https://a.example/3',
        canonicalKey: 'a3',
        host: 'a.example',
        snippet: 's',
        query: 'q',
        failureCode: 'TIMEOUT',
      },
      {
        jobId: `${PREFIX}2`,
        url: 'https://b.example/1',
        canonicalKey: 'b1',
        host: 'b.example',
        snippet: 's',
        query: 'q',
        failureCode: 'TIMEOUT',
      },
      {
        jobId: `${PREFIX}2`,
        url: 'https://b.example/2',
        canonicalKey: 'b2',
        host: 'b.example',
        snippet: 's',
        query: 'q',
        failureCode: 'ROBOTS',
      },
      {
        jobId: `${PREFIX}old`,
        url: 'https://o.example/1',
        canonicalKey: 'o1',
        host: 'o.example',
        snippet: 's',
        query: 'q',
        failureCode: 'OTHER',
      },
    ]) {
      await prisma.orm.public.ResearchJobSource.create(data);
    }
  });

  afterAll(async () => {
    await prisma.orm.public.ResearchJob.where((job) => job.id.like(`${PREFIX}%`)).deleteAndCount();
    await prisma.close();
  });

  const day = hoursAgo(24 * 7);

  it('counts the window by status and plan, and leaves older jobs out', async () => {
    const rows = await repo.statusByPlan(day);
    const total = rows.reduce((sum, row) => sum + row.count, 0);
    expect(total).toBe(8);
    expect(
      rows.find((row) => row.planSlug === 'team' && row.status === ResearchJobStatus.CANCELLED)
        ?.count,
    ).toBe(2);
  });

  it('sums the coverage counters and the money of the window', async () => {
    const coverage = await repo.coverage(day);
    expect(coverage).toMatchObject({
      pagesAttempted: 80,
      pagesRead: 64,
      searchesSent: 32,
      searchesAnswered: 32,
      costMicroUsd: 2000,
      vendorCostMicroUsd: 800,
    });
  });

  it('names the queue and the oldest waiting job', async () => {
    const queue = await repo.queue();
    expect(queue).toMatchObject({ queued: 1, running: 1, writing: 0 });
    expect(queue.oldestQueuedAt?.getTime()).toBe(hoursAgo(7).getTime());
  });

  it('groups failure codes and read routes by the stored codes, windowed', async () => {
    expect(await repo.failureReasons(day)).toEqual([
      { code: 'TIMEOUT', count: 2 },
      { code: 'ROBOTS', count: 1 },
    ]);
    const routes = await repo.readRoutes(day);
    expect(routes.map((row) => row.code).sort()).toEqual(['FEED', 'LIVE']);
  });

  it('counts a refund for a failed paid job, an empty partial, a cancel before any search, and not an exempt one', async () => {
    // job 2 (partial, no report), 3 (failed, paid), 4 (cancelled, no queries). Job 1 has a report, job 6 is EXEMPT, job 5 searched.
    expect(await repo.refunds(day)).toEqual({ jobs: 3, paidJobs: 1, paidValueMicroUsd: 1_000_000 });
  });

  it('sums the vendor spend since a moment', async () => {
    expect(await repo.vendorSpendSince(hoursAgo(24))).toBe(800);
    expect(await repo.vendorSpendSince(hoursAgo(3.5))).toBe(300);
  });

  it('pages every user newest first, with metadata only', async () => {
    const page = await repo.listPage(deepAdminJobsQuerySchema.parse({ limit: '10' }), NOW);
    expect(page.total).toBe(8);
    expect(page.rows.map((row) => row.id)).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `${PREFIX}${String(n)}`),
    );
    expect(JSON.stringify(page.rows.map((row) => toAdminJobRow(row)))).not.toContain(
      'private question',
    );
    const second = await repo.listPage(
      deepAdminJobsQuerySchema.parse({ limit: '10', page: '2' }),
      NOW,
    );
    expect(second.rows).toEqual([]);
    expect(second.total).toBe(8);
  });

  it('filters by status, plan and date, and finds an old job by its exact id', async () => {
    const run = (query: Record<string, string>) =>
      repo.listPage(deepAdminJobsQuerySchema.parse(query), NOW);
    expect((await run({ status: 'FAILED' })).total).toBe(2);
    expect((await run({ plan: 'team' })).total).toBe(3);
    expect((await run({ status: 'FAILED', plan: 'team' })).total).toBe(1);
    expect((await run({ from: hoursAgo(3.5).toISOString() })).total).toBe(3);
    expect((await run({ q: 'dd-user-b' })).total).toBe(4);
    expect((await run({ q: `${PREFIX}old` })).total).toBe(1);
    expect((await run({ q: 'a private question' })).total).toBe(0);
  });

  it('reads the gauge facts: stalled job, unsettled job, vendor out of credit and the database size', async () => {
    const gauges = new ResearchJobGaugesRepository(prisma as unknown as PrismaService);
    await prisma.orm.public.ResearchJob.where({ id: `${PREFIX}8` }).updateFirst({
      leaseToken: 'old',
      leaseUntil: hoursAgo(2),
      nextRunAt: hoursAgo(1),
    });
    const due = await gauges.oldestDueSince(NOW);
    expect(due?.getTime()).toBe(hoursAgo(1).getTime());
    const unsettled = await gauges.oldestUnsettledSince();
    expect(unsettled).toBeNull();
    await prisma.orm.public.ResearchJob.where({ id: `${PREFIX}3` }).updateFirst({
      finishedAt: hoursAgo(3),
    });
    expect((await gauges.oldestUnsettledSince())?.getTime()).toBe(hoursAgo(3).getTime());
    expect(await gauges.providersOutOfCredit()).toBe(0);
    expect(await gauges.databaseSizeBytes()).toBeGreaterThan(1_000_000);
  });

  it('counts exactly the jobs settlementOf releases, over every combination of the fields it reads', async () => {
    const statuses = [
      ResearchJobStatus.COMPLETED,
      ResearchJobStatus.COMPLETED_PARTIAL,
      ResearchJobStatus.CANCELLED,
      ResearchJobStatus.FAILED,
    ];
    const combos = statuses.flatMap((status) =>
      ['', 'a made-up report'].flatMap((report) =>
        [0, 1].flatMap((queries) =>
          [0, 1].flatMap((calls) =>
            [0, 1].map((sources) => ({ status, report, queries, calls, sources })),
          ),
        ),
      ),
    );
    const rows = combos.map((combo, index) => ({
      ...combo,
      id: `${PREFIX}m-${String(index)}`,
      reportMarkdown: combo.report === '' ? null : combo.report,
    }));
    const expected = rows.filter(
      (row) =>
        settlementOf({
          status: row.status,
          sourcesFound: row.sources,
          queriesUsed: row.queries,
          searchCalls: row.calls,
          searchesAnswered: 1,
          failedQueries: 0,
          reportMarkdown: row.reportMarkdown,
        }) === DeepResearchSettlement.RELEASE,
    ).length;
    const before = (await repo.refunds(day)).jobs;
    try {
      await prisma.orm.public.ResearchJob.createAndCount(
        rows.map((row) => ({
          ...base,
          id: row.id,
          runId: `${row.id}-run`,
          userId: 'dd-user-m',
          topic: 'a made-up matrix question',
          status: row.status,
          billing: ResearchJobBilling.INCLUDED,
          sourcesFound: row.sources,
          queriesUsed: row.queries,
          searchCalls: row.calls,
          searchesAnswered: 1,
          reportMarkdown: row.reportMarkdown,
          requestKey: `${row.id}-key`,
          createdAt: hoursAgo(1),
        })),
      );
      expect(expected).toBeGreaterThan(0);
      expect(expected).toBeLessThan(rows.length);
      expect((await repo.refunds(day)).jobs - before).toBe(expected);
    } finally {
      await prisma.orm.public.ResearchJob.where((job) =>
        job.id.like(`${PREFIX}m-%`),
      ).deleteAndCount();
    }
  });

  it('counts a platform link read once: the job row, the window coverage and the day spend all carry the same amount', async () => {
    const jobId = `${PREFIX}link`;
    await prisma.orm.public.ResearchJob.create({
      ...base,
      id: jobId,
      runId: `${jobId}-run`,
      userId: 'dd-user-link',
      topic: 'a made-up link question',
      status: ResearchJobStatus.RUNNING,
      billing: ResearchJobBilling.INCLUDED,
      requestKey: `${jobId}-key`,
      leaseToken: 'lease-link',
      createdAt: hoursAgo(0.5),
    });
    const jobs = new ResearchJobRepository(prisma as unknown as PrismaService);
    const ledger = new DeepVendorLedgerSpendService(repo);
    const dayBefore = (await ledger.today(NOW)).spentMicroUsd;
    const windowBefore = (await repo.coverage(day)).vendorCostMicroUsd;
    try {
      // Two waves, each writing what its link reads cost (the pages manager's checkpoint).
      for (const linkCost of [300, 200]) {
        const written = await jobs.checkpoint({
          jobId,
          leaseToken: 'lease-link',
          leaseUntil: new Date(NOW.getTime() + 60_000),
          add: { costMicroUsd: linkCost, vendorCostMicroUsd: linkCost },
        });
        expect(written).not.toBeNull();
      }
      const row = await prisma.orm.public.ResearchJob.where({ id: jobId })
        .first()
        .then((found) => requireRow(found, 'ResearchJob'));
      expect(Number(row.vendorCostMicroUsd)).toBe(500);
      expect(Number(row.costMicroUsd)).toBe(500);
      expect((await repo.coverage(day)).vendorCostMicroUsd - windowBefore).toBe(500);
      expect((await ledger.today(NOW)).spentMicroUsd - dayBefore).toBe(500);
    } finally {
      await prisma.orm.public.ResearchJob.where({ id: jobId }).deleteAndCount();
      await prisma.orm.public.ResearchCostEntry.where({ runId: `${jobId}-run` }).deleteAndCount();
    }
  });

  it('uses an index for the windowed list (no sequential scan of the jobs table)', async () => {
    const plan = await prisma.transaction(async (tx) => {
      await tx.execute(tx.raw.sql`SET LOCAL enable_seqscan = off`.affectedCount().build());
      return tx.query(
        tx.raw
          .sql`EXPLAIN SELECT "id" FROM "research_jobs" WHERE "createdAt" >= now() - interval '7 days' ORDER BY "createdAt" DESC, "id" DESC LIMIT 25`
          .returnsRow({ 'QUERY PLAN': 'pg/text@1' })
          .build(),
      );
    });
    expect(plan.map((row) => row['QUERY PLAN']).join('\n')).toMatch(/Index/u);
  });
});
