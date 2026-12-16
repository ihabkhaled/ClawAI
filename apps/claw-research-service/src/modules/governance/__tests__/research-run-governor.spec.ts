import { vi } from 'vitest';

import { ResearchRunStatus } from '../../../common/enums/research-run-status.enum';
import { ResearchWorkflowKind } from '../../../common/enums/research-workflow-kind.enum';
import { ResearchDepthLimitReason } from '../enums/research-depth-limit-reason.enum';
import { ResearchSpendKind } from '../enums/research-spend-kind.enum';
import { buildGovernance, configRow, planRow } from './governance-harness';
import type { ResearchRun } from '../../../generated/prisma';
import type { ExecuteResearchDto } from '../../research/dto/execute-research.dto';
import type { ResearchRunGrant } from '../types/research-governance.types';

const INTENT = 'who leads the project';

const dto = (patch: Partial<ExecuteResearchDto> = {}): ExecuteResearchDto => ({
  intent: INTENT,
  workflow: ResearchWorkflowKind.SEARCH_THEN_FETCH,
  threadId: 'thread-1',
  ...patch,
});

const done = (status: ResearchRunStatus = ResearchRunStatus.COMPLETED): ResearchRun =>
  ({ id: 'run', status }) as unknown as ResearchRun;

type Governance = ReturnType<typeof buildGovernance>;

/** Runs one governed run that consumes `searches` Tavily calls, and returns what it was granted. */
async function governed(
  g: Governance,
  runId: string,
  request: ExecuteResearchDto,
  searches = 1,
  status: ResearchRunStatus = ResearchRunStatus.COMPLETED,
): Promise<ResearchRunGrant> {
  let granted: ResearchRunGrant | null = null;
  await g.governor.govern('user-1', runId, request, async (grant) => {
    granted = grant;
    g.spend.record('user-1', ResearchSpendKind.SEARCH, searches, 'TAVILY');
    return done(status);
  });
  return granted as unknown as ResearchRunGrant;
}

describe('ResearchRunGovernorService', () => {
  it('lowers a depth above the plan cap, says so, and sizes the run from the lowered level', async () => {
    const g = buildGovernance({ plans: [planRow({ maxDepth: 2 })] });

    const grant = await governed(g, 'r1', dto({ depth: 5 }));

    expect(grant.dto.depth).toBe(2);
    expect(grant.budget).toEqual({ queries: 4, fetchTopN: 12 });
    expect(grant.warnings).toEqual([
      'Research depth was limited to level 2: your plan allows research up to this depth.',
    ]);
  });

  it("uses the admin's depth table", async () => {
    const levelBudgets = [1, 2, 3, 5, 7, 9].map((queries) => ({ queries, pages: 8 }));
    const g = buildGovernance({ config: configRow({ levelBudgets }) });

    expect((await governed(g, 'r1', dto({ depth: 3 }))).budget).toEqual({
      queries: 5,
      fetchTopN: 8,
    });
  });

  it('ignores a stored depth table that breaks the bounds', async () => {
    const levelBudgets = [1, 2, 3, 500, 700, 900].map((queries) => ({ queries, pages: 5000 }));
    const g = buildGovernance({ config: configRow({ levelBudgets }) });

    expect((await governed(g, 'r1', dto({ depth: 3 }))).budget).toEqual({
      queries: 6,
      fetchTopN: 14,
    });
  });

  it('writes what the run consumed, at the admin prices, under the thread', async () => {
    const g = buildGovernance();

    await governed(g, 'r1', dto({ depth: 3 }), 3);

    expect(g.ledger.runs.get('run:r1')).toMatchObject({
      userId: 'user-1',
      threadId: 'thread-1',
      jobRef: null,
      planSlug: 'pro',
      requestedDepth: 3,
      effectiveDepth: 3,
      deep: false,
      searchCalls: 3,
      costMicroUsd: 24_000,
      failed: false,
    });
    expect(g.ledger.direct.size).toBe(0);
  });

  it('keeps the job reference of a run with no chat thread (a Threads generation job)', async () => {
    const g = buildGovernance();

    await governed(g, 'r1', dto({ threadId: undefined, correlationId: 'job-77' }));

    expect(g.ledger.runs.get('run:r1')).toMatchObject({ threadId: null, jobRef: 'job-77' });
  });

  it('leaves a run with no depth untouched and asks nothing about the plan', async () => {
    const g = buildGovernance();
    const request = dto();

    const grant = await governed(g, 'r1', request);

    expect(grant).toEqual({ dto: request, budget: null, warnings: [] });
    expect(g.getEntitlements).not.toHaveBeenCalled();
  });

  it('asks nothing about the plan for depth 0 and 1', async () => {
    const g = buildGovernance();

    await governed(g, 'r1', dto({ depth: 1 }));

    expect(g.getEntitlements).not.toHaveBeenCalled();
  });

  it("stops granting deep research when the month's deep runs are used", async () => {
    const g = buildGovernance({ plans: [planRow({ monthlyDeepRuns: 2 })] });

    const depths = [];
    for (const runId of ['r1', 'r2', 'r3']) {
      depths.push((await governed(g, runId, dto({ depth: 4 }))).dto.depth);
    }

    expect(depths).toEqual([4, 4, 3]);
    expect(g.metrics.render()).toContain(
      'claw_research_depth_limited_total{reason="deep_runs_used"} 1',
    );
  });

  it('never grants the last deep run twice to two runs started together', async () => {
    const g = buildGovernance({ plans: [planRow({ monthlyDeepRuns: 1 })] });

    const grants = await Promise.all(
      ['r1', 'r2', 'r3', 'r4'].map((runId) => governed(g, runId, dto({ depth: 4 }))),
    );

    expect(grants.map((grant) => grant.dto.depth).filter((depth) => depth === 4)).toHaveLength(1);
  });

  it('holds the upper estimate of running deep runs against the money budget', async () => {
    const g = buildGovernance({
      plans: [planRow({ monthlyDeepRuns: 10, monthlyBudgetMicroUsd: 300_000n })],
    });
    const admit = (runId: string) =>
      g.admission.admit({ userId: 'user-1', runId, dto: dto({ depth: 4 }), now: new Date() });

    const first = await admit('r1');
    const second = await admit('r2');

    expect(first.effectiveDepth).toBe(4);
    expect(second).toMatchObject({
      effectiveDepth: 3,
      reason: ResearchDepthLimitReason.BUDGET_USED,
    });
  });

  it('gives the deep run back when the run failed before spending anything', async () => {
    const g = buildGovernance({ plans: [planRow({ monthlyDeepRuns: 1 })] });

    await governed(g, 'r1', dto({ depth: 4 }), 0, ResearchRunStatus.FAILED);
    const grant = await governed(g, 'r2', dto({ depth: 4 }));

    expect(grant.dto.depth).toBe(4);
  });

  it('closes the ledger row when the run throws', async () => {
    const g = buildGovernance();

    await expect(
      g.governor.govern('user-1', 'r1', dto({ depth: 2 }), async () => {
        throw new Error('database gone');
      }),
    ).rejects.toThrow('database gone');

    expect(g.ledger.runs.get('run:r1')).toMatchObject({ failed: true });
  });

  it('allows no deep level while the ledger is down, and still runs', async () => {
    const g = buildGovernance();
    g.ledger.broken = true;

    const grant = await governed(g, 'r1', dto({ depth: 4 }));

    expect(grant.dto.depth).toBe(3);
    expect(grant.warnings[0]).toContain('research budgets could not be checked');
  });

  // The row could not be opened (a lock timeout, a short database fault) but the run still
  // spent paid calls. They must reach the ledger once, or the money budget never sees them.
  it.each([2, 4])(
    'keeps the spend of a depth %i run whose ledger row could not be opened',
    async (depth) => {
      const g = buildGovernance();
      g.ledger.broken = true;

      await g.governor.govern('user-1', 'r1', dto({ depth }), async () => {
        g.ledger.broken = false;
        g.spend.record('user-1', ResearchSpendKind.SEARCH, 3, 'TAVILY');
        g.spend.record('user-1', ResearchSpendKind.FETCH, 2);
        return done();
      });

      await vi.waitFor(() => {
        expect([...g.ledger.direct.values()]).toHaveLength(1);
      });
      expect([...g.ledger.direct.values()][0]).toMatchObject({
        userId: 'user-1',
        searchCalls: 3,
        pageFetches: 2,
        costMicroUsd: 24_200,
      });
      expect(g.ledger.runs.size).toBe(0);
    },
  );

  it('writes no day row for an unledgered run that spent nothing', async () => {
    const g = buildGovernance();
    g.ledger.broken = true;

    await g.governor.govern('user-1', 'r1', dto({ depth: 2 }), async () => {
      g.ledger.broken = false;
      return done();
    });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(g.ledger.direct.size).toBe(0);
  });

  it('allows no deep level when the plan cannot be read', async () => {
    const g = buildGovernance();
    g.getEntitlements.mockRejectedValue(new Error('auth down'));

    expect((await governed(g, 'r1', dto({ depth: 5 }))).dto.depth).toBe(3);
  });

  it('gives an admin level 4 with no deep-run limit, and level 5 only when it is on', async () => {
    const g = buildGovernance({ plans: [] });
    g.getEntitlements.mockResolvedValue({ isAdmin: true, plan: { slug: 'free' } });

    expect((await governed(g, 'r1', dto({ depth: 5 }))).dto.depth).toBe(4);
  });

  it('does not treat a crawl as a depth run', async () => {
    const g = buildGovernance({ plans: [planRow({ maxDepth: 1 })] });

    const grant = await governed(
      g,
      'r1',
      dto({ workflow: ResearchWorkflowKind.SITE_CRAWL, depth: 5 }),
    );

    expect(grant.warnings).toEqual([]);
    expect(g.ledger.runs.get('run:r1')).toMatchObject({ deep: false, effectiveDepth: null });
  });

  it('puts a call made outside a run on the day row of that user', async () => {
    const g = buildGovernance();

    g.spend.record('user-9', ResearchSpendKind.FETCH, 1);
    g.spend.record('user-9', ResearchSpendKind.FETCH, 1);
    await vi.waitFor(() => {
      expect([...g.ledger.direct.values()][0]?.pageFetches).toBe(2);
    });

    expect([...g.ledger.direct.keys()][0]).toMatch(/^direct:user-9:\d{4}-\d{2}-\d{2}$/u);
    expect([...g.ledger.direct.values()][0]?.costMicroUsd).toBe(200);
  });

  // A page still being read when the 30 s page phase ends finishes after the run's row is
  // written. Its unit is real (the allowance consumed it) and must not vanish.
  it('puts a call that delivers after its run was closed on the day row, not nowhere', async () => {
    const g = buildGovernance();
    let release: () => void = () => {};
    const slowPage = new Promise<void>((resolve) => {
      release = resolve;
    });
    let straggler: Promise<void> = Promise.resolve();

    await g.governor.govern('user-1', 'r1', dto({ depth: 2 }), async () => {
      straggler = slowPage.then(() => g.spend.record('user-1', ResearchSpendKind.FETCH, 1));
      return done();
    });
    release();
    await straggler;

    await vi.waitFor(() => {
      expect([...g.ledger.direct.values()][0]?.pageFetches).toBe(1);
    });
    expect(g.ledger.runs.get('run:r1')).toMatchObject({ pageFetches: 0 });
  });

  it('never throws into the caller when a direct entry cannot be written', async () => {
    const g = buildGovernance();
    g.ledger.broken = true;

    expect(() => g.spend.record('user-9', ResearchSpendKind.FETCH, 1)).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

  it('puts no user, thread, run or query in the metrics or the cost line', async () => {
    const g = buildGovernance();

    await governed(g, 'run-secret-1', dto({ depth: 3 }));
    await new Promise((resolve) => setTimeout(resolve, 10));
    const text = g.metrics.render();

    expect(text).toContain(
      'claw_research_runs_total{workflow="search_then_fetch",outcome="completed",depth="3"} 1',
    );
    expect(text).toContain('claw_research_estimated_cost_micro_usd_total{kind="search"} 8000');
    for (const secret of ['user-1', 'thread-1', 'run-secret-1', INTENT]) {
      expect(text).not.toContain(secret);
    }
  });
});
