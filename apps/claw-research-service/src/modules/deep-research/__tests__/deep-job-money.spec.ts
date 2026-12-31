// A job under the rule with an accepted limit, on the side that knows costs: why it ended, what each part did, the
// money and the pause its owner sees. The rule is switched on here only; the released list still has the first rule.
import {
  DeepResearchAdmissionOutcome,
  DeepResearchAdmissionReason,
  type DeepResearchAdmissionResult,
  DeepResearchBudgetChoice,
  DeepResearchEligibilityReason,
  DeepResearchJobSize,
  type DeepResearchMoneyView,
  DeepResearchPriceLineKey,
} from '@claw/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchJobBilling, ResearchJobStatus } from '../../../generated/prisma';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepJobEndManager } from '../managers/deep-job-end.manager';
import { DeepJobMoneyService } from '../services/deep-job-money.service';
import { DeepJobSettlementService } from '../services/deep-job-settlement.service';
import { DeepResearchJobsService } from '../services/deep-research-jobs.service';
import type { DeepJobQueryAnswer } from '../types/deep-discovery.types';
import { lineFactsOf } from '../utilities/deep-job-money.utility';
import { emptyPlanState } from '../utilities/deep-job-plan-state.utility';
import { emptySearchPhase, noteQuery } from '../utilities/deep-job-search-phase.utility';
import { checkpointAfterSearch } from '../utilities/deep-job-search-checkpoint.utility';
import { settleDecisionOf } from '../utilities/deep-job-settlement.utility';
import { toJobView } from '../utilities/deep-job-view.utility';
import { makeAdmission, startRequest } from './deep-admission-harness';
import { makeJob } from './deep-research-harness';

vi.mock('../constants/deep-price-policy.constants', async (original) => ({
  ...(await original<object>()),
  DEEP_IMPLEMENTED_PRICE_POLICIES: [1, 2],
}));

const { COMPLETED, COMPLETED_PARTIAL, CANCELLED, FAILED } = ResearchJobStatus;
const VIDEO = DeepResearchPriceLineKey.AUDIOVISUAL_VIDEO;
const DONE = new Date('2026-12-30T12:00:00.000Z');

const limitJob = (over: Parameters<typeof makeJob>[0] = {}) =>
  makeJob({
    userId: 'user-1',
    requestKey: 'page:1',
    billing: ResearchJobBilling.PAID,
    pricePolicyVersion: 2,
    status: COMPLETED,
    stopReason: DeepJobStopReason.QUERY_CAP,
    reportMarkdown: 'a report',
    searchesAnswered: 9,
    queriesUsed: 4,
    costMicroUsd: 750_000n,
    finishedAt: DONE,
    settledAt: null,
    planState: { ...emptyPlanState(), searchUnits: { answered: 3, failed: 1 } } as never,
    ...over,
  });

const MONEY: DeepResearchMoneyView = {
  limitMicroUsd: 5_000_000,
  usedMicroUsd: 1_000_000,
  heldMicroUsd: 0,
  leftMicroUsd: 4_000_000,
  lines: [],
  final: null,
};

describe('why an ended job is settled', () => {
  const byOwner = { status: CANCELLED, stopReason: DeepJobStopReason.CANCELLED_BY_USER };

  it.each([
    ['a cancel after work', byOwner, 'CONSUME', 'CANCELLED_BY_OWNER'],
    [
      'a cancel before any search: charged what was used, which is nothing',
      { ...byOwner, queriesUsed: 0, costMicroUsd: 0n },
      'CONSUME',
      'CANCELLED_BY_OWNER',
    ],
    [
      'a stop because the feature was switched off',
      { status: CANCELLED, stopReason: DeepJobStopReason.FEATURE_SWITCHED_OFF },
      'RELEASE',
      null,
    ],
    [
      'a stop because the plan changed',
      { status: CANCELLED, stopReason: DeepJobStopReason.PLAN_NO_LONGER_ALLOWS },
      'RELEASE',
      null,
    ],
    ['a report', {}, 'CONSUME', 'DELIVERED'],
    ['a partial report', { status: COMPLETED_PARTIAL }, 'CONSUME', 'DELIVERED'],
    ['sources without a report', { reportMarkdown: null }, 'RELEASE', null],
    [
      'a report no paid search answered for',
      { searchesAnswered: 0, failedQueries: 9 },
      'RELEASE',
      null,
    ],
    ['a failure, even with a report on the row', { status: FAILED }, 'RELEASE', null],
    [
      'a report that came after the job was given up: the refund already promised stands',
      { status: COMPLETED_PARTIAL, stopReason: DeepJobStopReason.REPORT_NOT_WRITTEN },
      'RELEASE',
      null,
    ],
  ])('%s', (_name, over, settlement, cause) => {
    expect(settleDecisionOf(limitJob(over))).toEqual({ settlement, cause });
  });

  it('decides nothing while the job runs, and leaves the older rules as they were', () => {
    expect(settleDecisionOf(limitJob({ status: ResearchJobStatus.RUNNING }))).toBeNull();
    for (const pricePolicyVersion of [null, 1]) {
      const older = { ...byOwner, pricePolicyVersion, searchCalls: 0, sourcesFound: 0 };
      expect(settleDecisionOf(limitJob(older))).toEqual({ settlement: 'RELEASE', cause: null });
      expect(settleDecisionOf(limitJob({ ...older, searchCalls: 1 }))).toEqual({
        settlement: 'CONSUME',
        cause: null,
      });
    }
  });
});

describe('what each part of a job did', () => {
  it('gives the job itself every cost no option used, so the parts add up to the job', () => {
    const lines = lineFactsOf(limitJob(), [
      { key: VIDEO, costMicroUsd: 200_000, tried: 5, done: 2 },
    ]);

    expect(lines).toEqual([
      { key: 'BASE', usedCostMicroUsd: 550_000, ran: true, countedUnits: 4, doneUnits: 3 },
      { key: VIDEO, usedCostMicroUsd: 200_000, ran: true, countedUnits: 5, doneUnits: 2 },
    ]);
  });

  it('says an option whose every call failed did not run', () => {
    const [, video] = lineFactsOf(limitJob(), [{ key: VIDEO, costMicroUsd: 0, tried: 3, done: 0 }]);
    expect(video).toMatchObject({ ran: false, countedUnits: 3, doneUnits: 0 });
  });

  it('counts the searches the providers died before, never past the cap, and no others', () => {
    const planState = {
      ...emptyPlanState(),
      pending: ['a', 'b', 'c'],
      inflight: ['d'],
      searchUnits: { answered: 3, failed: 1 },
    } as never;
    const counted = (stopReason: DeepJobStopReason, maxQueries: number) =>
      lineFactsOf(limitJob({ planState, stopReason, maxQueries }), [])[0]?.countedUnits;

    expect(counted(DeepJobStopReason.PROVIDERS_UNAVAILABLE, 40)).toBe(8);
    expect(counted(DeepJobStopReason.PROVIDERS_UNAVAILABLE, 6)).toBe(6);
    // The owner's own cancel or limit leaves the count: it is not our failure.
    expect(counted(DeepJobStopReason.CANCELLED_BY_USER, 40)).toBe(4);
    expect(counted(DeepJobStopReason.COST_CAP, 40)).toBe(4);
  });

  it('counts the searches still planned when the time ran out: 10 answered of 100 is not all of them', () => {
    const planState = {
      ...emptyPlanState(),
      pending: Array.from({ length: 90 }, (_, index) => `q${index}`),
      searchUnits: { answered: 10, failed: 0 },
    } as never;
    const [base] = lineFactsOf(
      limitJob({ planState, stopReason: DeepJobStopReason.TIME_CAP, maxQueries: 150 }),
      [],
    );

    expect(base).toMatchObject({ countedUnits: 100, doneUnits: 10 });
  });

  it('counts an option unit that was scheduled and never searched before the time ran out', () => {
    const unit = { queries: [], answered: 0, failed: 0 };
    const planState = {
      ...emptyPlanState(),
      optionWork: {
        [VIDEO]: { units: [unit], started: 10, done: 1, failed: 0, ended: false, languages: [] },
      },
    } as never;
    const counted = (stopReason: DeepJobStopReason) =>
      lineFactsOf(limitJob({ planState, stopReason }), [])[1]?.countedUnits;

    expect(counted(DeepJobStopReason.TIME_CAP)).toBe(10);
    expect(counted(DeepJobStopReason.CANCELLED_BY_USER)).toBe(1);
  });

  it('a job that did nothing ran nothing', () => {
    expect(lineFactsOf(limitJob({ costMicroUsd: 0n, planState: {} as never }), [])).toEqual([
      { key: 'BASE', usedCostMicroUsd: 0, ran: false, countedUnits: 0, doneUnits: 0 },
    ]);
  });
});

describe('counting searches', () => {
  const answer = (over: Partial<DeepJobQueryAnswer>): DeepJobQueryAnswer => ({
    hits: [],
    sent: 4,
    answered: 0,
    cached: 0,
    engines: [],
    rateLimited: false,
    allowanceRefused: false,
    moneyRefused: false,
    ...over,
  });
  const after = (pricePolicyVersion: number | null) => {
    const phase = emptySearchPhase(0, emptyPlanState());
    // One engine of four answered and found nothing: the search is done.
    noteQuery(phase, answer({ answered: 1 }), new Set());
    noteQuery(phase, answer({}), new Set());
    // The job's own limit stopped this one: not a failure.
    noteQuery(phase, answer({ sent: 0, moneyRefused: true }), new Set());
    const context = {
      job: limitJob({ pricePolicyVersion }),
      leaseToken: 'lease',
      startedAt: Date.now(),
      limits: { leaseMs: 1_000 },
      settings: {},
    } as never;
    const totals = { searchCalls: 0, platformCalls: 0, costMicroUsd: 0 } as never;
    return checkpointAfterSearch(context, phase, totals, 10).planState;
  };

  it('counts one unit per search, whatever the number of engines, on top of the earlier ones', () => {
    expect(after(2)?.searchUnits).toEqual({ answered: 4, failed: 2 });
  });

  it('writes nothing new on a job of the older rules', () => {
    const planState = after(null);
    expect(planState?.searchUnits).toEqual({ answered: 3, failed: 1 });
    expect(checkpointKeysOfOlderJob()).not.toContain('searchUnits');
  });

  const checkpointKeysOfOlderJob = (): string[] => {
    const phase = emptySearchPhase(0, emptyPlanState());
    const context = {
      job: makeJob({ planState: emptyPlanState() as never }),
      leaseToken: 'lease',
      startedAt: Date.now(),
      limits: { leaseMs: 1_000 },
      settings: {},
    } as never;
    const totals = { searchCalls: 0, platformCalls: 0, costMicroUsd: 0 } as never;
    const { planState } = checkpointAfterSearch(context, phase, totals, 10);
    return Object.keys(JSON.parse(JSON.stringify(planState)) as object);
  };
});

describe('settling and showing', () => {
  let t: ReturnType<typeof makeAdmission>;
  const charges = { optionTotals: vi.fn() };
  const ask = vi.fn();
  const moneyService = () => new DeepJobMoneyService(charges as never, { money: ask } as never);

  beforeEach(() => {
    t = makeAdmission();
    charges.optionTotals.mockReset().mockResolvedValue([]);
    ask.mockReset().mockResolvedValue(MONEY);
  });

  const settlementService = () =>
    new DeepJobSettlementService(
      t.store as never,
      t.allowance as never,
      undefined,
      undefined,
      undefined,
      moneyService(),
    );
  const settle = async (over: Parameters<typeof makeJob>[0]) => {
    const job = t.store.addFinished(limitJob(over));
    await settlementService().settle(job.id);
    return t.allowance.settleCalls;
  };

  it('tells auth-service that the owner cancelled, when, and what was used', async () => {
    const calls = await settle({
      status: CANCELLED,
      stopReason: DeepJobStopReason.CANCELLED_BY_USER,
      reportMarkdown: null,
    });

    expect(calls).toEqual([
      {
        userId: 'user-1',
        requestId: 'page:1',
        settlement: 'CONSUME',
        spentMicroUsd: 750_000,
        pricePolicyVersion: 2,
        cause: 'CANCELLED_BY_OWNER',
        lines: [
          { key: 'BASE', usedCostMicroUsd: 750_000, ran: true, countedUnits: 4, doneUnits: 3 },
        ],
        cancelledAt: DONE.toISOString(),
      },
    ]);
  });

  it.each([
    [
      'the searches and the part of the report already paid for',
      {},
      { usedCostMicroUsd: 750_000, ran: true, countedUnits: 4, doneUnits: 3 },
    ],
    [
      'nothing, when nothing was used',
      { costMicroUsd: 0n, queriesUsed: 0, searchesAnswered: 0, planState: {} as never },
      { usedCostMicroUsd: 0, ran: false, countedUnits: 0, doneUnits: 0 },
    ],
  ])('a cancel while the report is written tells %s, once', async (_name, over, base) => {
    const job = t.store.addFinished(
      limitJob({
        status: ResearchJobStatus.WRITING,
        stopReason: null,
        reportMarkdown: null,
        finishedAt: null,
        ...over,
      }),
    );
    const jobs = Object.assign(t.store, {
      findOwned: t.store.findById,
      requestCancel: vi.fn(),
      claimById: async () => null,
      cancelWriting: async (id: string, _userId: string, stopReason: string, now: Date) => {
        if (t.store.rows.get(id)?.status !== ResearchJobStatus.WRITING) return false;
        t.store.end(id, { status: CANCELLED, stopReason, finishedAt: now });
        return true;
      },
    });
    const views = new DeepResearchJobsService(
      jobs as never,
      {} as never,
      { forDetail: async () => [] } as never,
      { findById: async () => null } as never,
      {} as never,
      {} as never,
      new DeepJobEndManager(jobs as never, settlementService(), t.events as never),
    );

    await views.cancel('user-1', job.id);
    await views.cancel('user-1', job.id);

    expect(t.allowance.settleCalls).toEqual([
      expect.objectContaining({
        settlement: 'CONSUME',
        cause: 'CANCELLED_BY_OWNER',
        spentMicroUsd: base.usedCostMicroUsd,
        lines: [{ key: 'BASE', ...base }],
        cancelledAt: t.store.rows.get(job.id)?.finishedAt?.toISOString(),
      }),
    ]);
  });

  it('sends a job of the older rules exactly what it sent before', async () => {
    const calls = await settle({ pricePolicyVersion: null });

    expect(calls).toEqual([
      {
        userId: 'user-1',
        requestId: 'page:1',
        settlement: 'CONSUME',
        spentMicroUsd: 750_000,
      },
    ]);
    expect(charges.optionTotals).not.toHaveBeenCalled();
  });

  const shown = (job: ReturnType<typeof makeJob>) =>
    new DeepResearchJobsService(
      { findOwned: async () => job, queuedOrder: async () => [] } as never,
      {} as never,
      { forDetail: async () => [] } as never,
      { findById: async () => null } as never,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      undefined,
      moneyService(),
    ).get('user-1', job.id);

  it('shows the owner the money auth-service worked out, and nothing internal', async () => {
    const money = { heldMicroUsd: 30n, finalizationReserveMicroUsd: 12n };

    const view = await shown(limitJob({ ...money, finishedAt: null }));

    expect(view.money).toEqual(MONEY);
    expect(ask).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'page:1', pricePolicyVersion: 2, heldCostMicroUsd: 42 }),
    );
    expect(JSON.stringify(view)).not.toMatch(/margin|costMicroUsd|reserveMicroUsd|maxCost/iu);
    // Nothing is kept for a report once the job ended.
    await shown(limitJob({ ...money, finishedAt: new Date() }));
    expect(ask).toHaveBeenLastCalledWith(expect.objectContaining({ heldCostMicroUsd: 30 }));
  });

  it('keeps the page alive when auth-service cannot answer: the money is unknown, not zero', async () => {
    ask.mockRejectedValue(new Error('down'));
    await expect(shown(limitJob())).resolves.toMatchObject({ money: null, status: COMPLETED });
  });

  it.each([
    ['a job of the older rules', { pricePolicyVersion: null }],
    ['an administrator', { billing: ResearchJobBilling.EXEMPT }],
    ['a rule this image does not run', { pricePolicyVersion: 3 }],
  ])('asks nothing and sends no field for %s', async (_name, over) => {
    const view = await shown(limitJob(over));
    expect('money' in view).toBe(false);
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('the pause an owner sees', () => {
  const paused = {
    status: ResearchJobStatus.PAUSED_BUDGET,
    pauseId: 'pause-1',
    pauseRevision: 3,
    pauseReason: 'BUDGET_REACHED',
    pausedAt: DONE,
    decisionDeadlineAt: new Date('2026-12-31T12:00:00.000Z'),
  };

  it('has its reason and its deadline', () => {
    expect(toJobView(limitJob(paused), DONE).pause).toEqual({
      state: 'PAUSED_BUDGET',
      reason: 'BUDGET_REACHED',
      pauseId: 'pause-1',
      revision: 3,
      pausedAt: '2026-12-30T12:00:00.000Z',
      deadlineAt: '2026-12-31T12:00:00.000Z',
      topUp: null,
    });
    const open = limitJob({ ...paused, pauseReason: 'OWNER', decisionDeadlineAt: null });
    expect(toJobView(open, DONE).pause).toMatchObject({ reason: 'OWNER', deadlineAt: null });
  });

  it.each([
    ['running again', { status: ResearchJobStatus.RUNNING }],
    ['paused for a reason this image does not know', { pauseReason: 'LATER_WORD' }],
    ['paused without an id', { pauseId: null }],
  ])('is absent for a job that is %s', (_name, over) => {
    expect('pause' in toJobView(limitJob({ ...paused, ...over }), DONE)).toBe(false);
  });
});

describe('starting under the newest rule this image runs', () => {
  const answer = (over: Partial<DeepResearchAdmissionResult>): DeepResearchAdmissionResult => ({
    outcome: DeepResearchAdmissionOutcome.PAID,
    reason: null,
    size: DeepResearchJobSize.STANDARD,
    priceMicroUsd: 5_000_000,
    limit: null,
    used: 0,
    remaining: null,
    creditAvailableMicroUsd: 9_000_000,
    ...over,
  });
  const bought = startRequest({
    budgetMicroUsd: 5_000_000,
    confirmedPaid: true,
    confirmedPriceMicroUsd: 5_000_000,
  });

  it('names the rule and stores the one auth-service answered', async () => {
    const t = makeAdmission();
    t.allowance.admit.mockResolvedValue(answer({ pricePolicyVersion: 2 }));

    await t.service.start(bought);

    expect(t.allowance.admit).toHaveBeenCalledWith(
      expect.objectContaining({ pricePolicyVersion: 2, budgetMicroUsd: 5_000_000 }),
    );
    expect(t.store.visible()[0]?.pricePolicyVersion).toBe(2);
  });

  it('has a second limit checked before anything is charged', async () => {
    const t = makeAdmission();
    t.allowance.admit.mockResolvedValue(answer({ pricePolicyVersion: 2 }));
    const second = { secondLimitMicroUsd: 8_000_000 };
    await t.service.start({
      ...bought,
      ...second,
      budgetChoice: DeepResearchBudgetChoice.CONTINUE_TO_SECOND_LIMIT,
    });
    expect(t.allowance.admit).toHaveBeenLastCalledWith(expect.objectContaining(second));
  });

  it('stores no rule for a job of the older ones', async () => {
    const t = makeAdmission();
    t.allowance.admit.mockResolvedValue(answer({}));
    await t.service.start(bought);
    expect(t.store.visible()[0]?.pricePolicyVersion).toBeNull();
  });

  it('gives back and starts nothing under a rule it does not run', async () => {
    const t = makeAdmission();
    t.allowance.admit.mockResolvedValue(answer({ pricePolicyVersion: 3 }));

    await expect(t.service.start(bought)).rejects.toMatchObject({
      code: 'DEEP_RESEARCH_ADMISSION_UNAVAILABLE',
    });

    expect(t.allowance.settleCalls).toEqual([expect.objectContaining({ settlement: 'RELEASE' })]);
    expect(t.store.visible()).toEqual([]);
  });

  it("passes on the rule's own word for a refusal", async () => {
    const t = makeAdmission();
    t.allowance.admit.mockResolvedValue(
      answer({
        outcome: DeepResearchAdmissionOutcome.REFUSED,
        reason: DeepResearchAdmissionReason.PLAN_OFF,
        eligibility: DeepResearchEligibilityReason.DAILY_SPEND_LIMIT,
      }),
    );
    await expect(t.service.start(bought)).rejects.toMatchObject({
      details: expect.objectContaining({ eligibility: 'DAILY_SPEND_LIMIT' }),
    });
  });
});
