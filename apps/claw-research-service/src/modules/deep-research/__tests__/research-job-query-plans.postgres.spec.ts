// The query plans of the job list, the claim and the sweeps on 10,000 made-up jobs. It runs the repositories' own
// methods, takes the SQL they sent and asks PostgreSQL for its plan: none may read `research_jobs` row by row.
// Runs only when DEEP_QUERY_PLAN_PG_URL names a THROWAWAY database with the research migrations applied and no job
// in it (never dev or prod data). Add DEEP_QUERY_PLAN_PRINT=1 to print every plan.
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaDatabase } from '../../../generated/prisma/client';
import type { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { ResearchJobGaugesRepository } from '../repositories/research-job-gauges.repository';
import { ResearchJobListRepository } from '../repositories/research-job-list.repository';
import { ResearchJobPauseRepository } from '../repositories/research-job-pause.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import type { ListDeepJobsDto } from '../dto/deep-job-list.dto';

const URL = process.env['DEEP_QUERY_PLAN_PG_URL'];
const PRINT = process.env['DEEP_QUERY_PLAN_PRINT'] === '1';
const NOW = new Date();
const daysAgo = (days: number): Date => new Date(NOW.getTime() - days * 86_400_000);

// 10,000 jobs over 90 days for 500 users (one owns a tenth): almost all finished and settled, a few waiting,
// running, writing and starting. That is the shape the list, the claim and the sweeps work against.
const SEED = `
INSERT INTO "research_jobs" ("id", "userId", "runId", "topic", "title", "planSlug", "status", "stage", "planState",
  "maxQueries", "maxPages", "maxMinutes", "requestKey", "leaseToken", "leaseUntil", "settledAt", "finishedAt",
  "deletedAt", "reportRequestedAt", "nextRunAt", "expiresAt", "createdAt", "updatedAt")
SELECT 'j' || g,
  'u' || CASE WHEN g % 10 = 0 THEN 0 ELSE g % 500 END,
  'r' || g,
  'made up topic number ' || g,
  'title ' || g,
  (ARRAY['free', 'starter', 'pro'])[1 + g % 3],
  s.status::"ResearchJobStatus",
  CASE WHEN s.status = 'QUEUED' AND g % 2000 = 1 THEN 'ADMITTING' END,
  '{}'::jsonb, 10, 10, 10,
  'k' || g,
  CASE WHEN s.status = 'RUNNING' THEN 't' || g END,
  CASE WHEN s.status = 'RUNNING' THEN now() + interval '1 minute' END,
  CASE WHEN s.done AND g % 997 <> 0 THEN c.at END,
  CASE WHEN s.done THEN c.at END,
  CASE WHEN s.done AND g % 50 = 0 THEN c.at END,
  CASE WHEN s.status = 'WRITING' THEN c.at END,
  c.at, c.at + interval '30 days', c.at, c.at
FROM generate_series(1, 10000) AS g
CROSS JOIN LATERAL (SELECT v.status, v.status NOT IN ('QUEUED', 'RUNNING', 'WRITING') AS done FROM (SELECT CASE
    WHEN g % 1000 IN (1, 2, 3, 4, 5) THEN 'QUEUED'
    WHEN g % 1000 IN (6, 7, 8) THEN 'RUNNING'
    WHEN g % 1000 IN (9, 10) THEN 'WRITING'
    WHEN g % 1000 < 760 THEN 'COMPLETED'
    WHEN g % 1000 < 860 THEN 'COMPLETED_PARTIAL'
    WHEN g % 1000 < 910 THEN 'CANCELLED'
    ELSE 'FAILED' END AS status) AS v) AS s
-- Jobs still in flight are always the newest rows, so a walk from the oldest has to pass every ended one.
CROSS JOIN LATERAL (SELECT CASE WHEN s.done
    THEN now() - interval '1 day' - ((g % 89) * interval '1 day') - (g * interval '1 second')
    ELSE now() - (g * interval '100 milliseconds') END AS at) AS c`;

type PlanNode = {
  'Node Type': string;
  'Relation Name'?: string;
  'Index Name'?: string;
  'Rows Removed by Filter'?: number;
  Plans?: PlanNode[];
};

const nodesOf = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).flatMap(nodesOf)];

const listQuery = (over: Partial<ListDeepJobsDto> = {}): ListDeepJobsDto =>
  ({ page: 1, limit: 20, ...over }) as ListDeepJobsDto;

type Statement = { query: string; params: readonly unknown[] };

/** A client that reports every statement it sends. */
const openClient = (report: (statement: Statement) => void) =>
  createPrismaDatabase(URL ?? '', {
    middleware: [
      {
        name: 'record-statements',
        familyId: 'sql',
        beforeEncode: async (plan) => {
          report({ query: plan.sql, params: [...plan.params] });
        },
      },
    ],
  });

/** `timestamp` columns hold UTC; the `pg` driver would otherwise write a Date in local time. */
const driverValue = (value: unknown): unknown =>
  value instanceof Date ? value.toISOString().replace('Z', '') : value;

describe.skipIf(URL === undefined)('Deep research job query plans on 10,000 jobs', () => {
  let prisma: ReturnType<typeof openClient>;
  let jobs: ResearchJobRepository;
  let list: ResearchJobListRepository;
  let writing: ResearchJobEvidenceRepository;
  let gauges: ResearchJobGaugesRepository;
  let pauses: ResearchJobPauseRepository;
  let sent: Statement[] = [];
  const explainer = new Client({ connectionString: URL });

  beforeAll(async () => {
    prisma = openClient((statement) => {
      sent.push(statement);
    });
    await explainer.connect();
    const client = prisma as unknown as PrismaService;
    jobs = new ResearchJobRepository(client);
    list = new ResearchJobListRepository(client);
    writing = new ResearchJobEvidenceRepository(client);
    gauges = new ResearchJobGaugesRepository(client);
    pauses = new ResearchJobPauseRepository(client);
    const jobsBefore = await prisma.orm.public.ResearchJob.aggregate((agg) => ({
      total: agg.count(),
    }));
    if (jobsBefore.total !== 0) {
      throw new Error('DEEP_QUERY_PLAN_PG_URL must be a throwaway database with no job in it');
    }
    await explainer.query(SEED);
    await explainer.query('VACUUM ANALYZE "research_jobs"');
  }, 120_000);

  afterAll(async () => {
    await explainer.query(`DELETE FROM "research_jobs" WHERE "requestKey" LIKE 'k%'`);
    await explainer.end();
    await prisma.close();
  });

  /** Runs `call`, then asks for the plan of every statement it sent that touches the job table. */
  async function plansOf(name: string, call: () => Promise<unknown>): Promise<string[]> {
    sent = [];
    await call();
    const statements = sent.filter(
      ({ query }) => query.includes('research_jobs') && /^\s*(SELECT|UPDATE|DELETE)/u.test(query),
    );
    expect(statements.length, `${name} sent no statement on research_jobs`).toBeGreaterThan(0);
    const scans: string[] = [];
    for (const { query, params } of statements) {
      // ANALYZE runs the statement, so only a read gets it.
      const options = /^\s*SELECT/u.test(query) ? 'ANALYZE, FORMAT JSON' : 'FORMAT JSON';
      const { rows } = await explainer.query<{ 'QUERY PLAN': [{ Plan: PlanNode }] }>(
        `EXPLAIN (${options}) ${query}`,
        params.map(driverValue),
      );
      const plan = rows[0]?.['QUERY PLAN'][0].Plan;
      const nodes = plan === undefined ? [] : nodesOf(plan);
      const used = nodes
        .filter(
          (node) => node['Index Name'] !== undefined || node['Relation Name'] === 'research_jobs',
        )
        .map((node) => `${node['Node Type']} ${node['Index Name'] ?? ''}`.trim());
      scans.push(...used);
      const thrown = Math.max(0, ...nodes.map((node) => node['Rows Removed by Filter'] ?? 0));
      if (PRINT) {
        process.stdout.write(
          `PLAN ${name} :: ${used.join(' + ')} :: discarded=${String(thrown)}\n`,
        );
      }
    }
    return scans;
  }

  const sequential = (scans: string[]): string[] => scans.filter((s) => s.startsWith('Seq Scan'));

  it('reads one owner list, filtered, searched and paged, through an index', async () => {
    const scans = [
      ...(await plansOf('list.owned', () => jobs.listOwned('u0', 20))),
      ...(await plansOf('list.page1', () => list.listPage('u0', listQuery()))),
      ...(await plansOf('list.page40', () => list.listPage('u0', listQuery({ page: 40 })))),
      ...(await plansOf('list.pastEnd', () => list.listPage('u7', listQuery({ page: 99 })))),
      ...(await plansOf('list.status', () => list.listPage('u0', listQuery({ status: 'FAILED' })))),
      ...(await plansOf('list.search', () => list.listPage('u0', listQuery({ q: 'number 120' })))),
      ...(await plansOf('list.one', () => jobs.findOwned('j10', 'u0'))),
    ];

    expect(sequential(scans)).toEqual([]);
  });

  it('pages one owner list without a gap or a repeat', async () => {
    const first = await list.listPage('u0', listQuery());
    const second = await list.listPage('u0', listQuery({ page: 2 }));
    const ids = [...first.rows, ...second.rows].map((row) => row.id);

    expect(new Set(ids).size).toBe(40);
    expect(second.total).toBe(first.total);
    expect(first.total).toBeGreaterThan(500);
    expect(second.rows[0]?.createdAt.getTime()).toBeLessThanOrEqual(
      first.rows.at(-1)?.createdAt.getTime() ?? 0,
    );
  });

  it('counts what a start reads through an index', async () => {
    const window = { userId: 'u0', dayStart: daysAgo(1), monthStart: daysAgo(30) };

    // The month's own total of a heavy owner may fairly read a large share of the table.
    const scans = await plansOf('start.usage', () => jobs.usage(window));

    expect(sequential(scans)).toEqual([]);
  });

  it('claims through an index', async () => {
    const until = new Date(NOW.getTime() + 60_000);
    const scans = [
      ...(await plansOf('claim.next', () => jobs.claimNext('t-new', NOW, until, 1000))),
      ...(await plansOf('claim.byId', () => jobs.claimById('j1001', 't-one', NOW, until))),
      ...(await plansOf('claim.running', () => jobs.runningCount())),
      ...(await plansOf('claim.queue', () => jobs.queuedOrder())),
    ];

    expect(sequential(scans)).toEqual([]);
  });

  it('sweeps through an index', async () => {
    const scans = [
      ...(await plansOf('sweep.pending', () => jobs.claimStalePending(NOW, 20))),
      ...(await plansOf('sweep.unsettled', () => jobs.unsettled(50))),
      ...(await plansOf('sweep.oldestUnsettled', () => jobs.oldestUnsettledSince())),
      ...(await plansOf('sweep.retention', () => jobs.emptyExpired(daysAgo(89), NOW, 25))),
      ...(await plansOf('sweep.expiring', () =>
        jobs.listExpiring(NOW, new Date(NOW.getTime() + 3 * 24 * 60 * 60 * 1000), 25),
      )),
      ...(await plansOf('sweep.goneAccounts', () => jobs.deleteSettledOfGoneAccounts(25))),
      ...(await plansOf('sweep.writing', () => writing.listWriting(20))),
      ...(await plansOf('sweep.pausesOver', () => pauses.listToEnd(20))),
      ...(await plansOf('sweep.topUps', () => pauses.listExtending(20))),
      ...(await plansOf('gauge.due', () => gauges.oldestDueSince(NOW))),
      ...(await plansOf('gauge.unsettled', () => gauges.oldestUnsettledSince())),
    ];

    expect(sequential(scans)).toEqual([]);
  });
});
