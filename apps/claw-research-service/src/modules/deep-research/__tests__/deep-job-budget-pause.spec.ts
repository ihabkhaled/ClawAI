import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { type ResearchJob, ResearchJobBilling, ResearchJobStatus } from '../../../generated/prisma';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepAllowanceUnavailableError } from '../errors/deep-allowance-unavailable.error';
import { DeepJobDecisionsService } from '../services/deep-job-decisions.service';
import { DeepResearchJobsService } from '../services/deep-research-jobs.service';
import { pausesAtLimit } from '../utilities/deep-job-pause.utility';
import { initialPlanState } from '../utilities/deep-job-query-planner.utility';
import { DEFAULT_DEEP_WORKER_LIMITS } from '../utilities/deep-worker-limits.utility';
import { ownBoundsOf } from '../utilities/deep-job-bounds.utility';
import { limitJob, makePauseHarness, type PauseHarness } from './deep-job-pause-harness';

vi.mock('../constants/deep-price-policy.constants', async (original) => ({
  ...(await original<object>()),
  DEEP_IMPLEMENTED_PRICE_POLICIES: [1, 2],
}));

const { PAUSED_BUDGET, EXTENDING, QUEUED, COMPLETED, CANCELLED } = ResearchJobStatus;
const HOUR = 3_600_000;
const START = new Date('2026-12-30T10:00:00.000Z');

/** The owner's side: the decision and the cancel services on the same in-memory jobs. */
function ownerOf(harness: PauseHarness, money?: object) {
  const { store, finalizer, pauses } = harness;
  Object.assign(store, {
    findOwned: async (id: string, userId: string) => {
      const job = store.jobs.get(id);
      return job?.userId === userId ? job : null;
    },
    queuedOrder: async () => [],
    requestCancel: async (id: string) => {
      const job = store.job(id);
      if (job.finishedAt === null) store.jobs.set(id, { ...job, cancelRequested: true });
    },
    requestFinish: async (id: string, _userId: string, finishReason: string) => {
      const job = store.job(id);
      if (job.finishReason !== null || job.cancelRequested) return false;
      store.jobs.set(id, { ...job, finishReason });
      return true;
    },
  });
  const views = new DeepResearchJobsService(
    store as never,
    {} as never,
    { forDetail: async () => [] } as never,
    { findById: async () => null } as never,
    finalizer,
    {} as never,
    {} as never,
    undefined,
    undefined,
    undefined,
    money as never,
    pauses,
  );
  const decisions = new DeepJobDecisionsService(store as never, views, pauses, finalizer);
  return { views, decisions };
}

const answerOf = (job: ResearchJob, addMicroUsd: number) => ({
  pauseId: job.pauseId as string,
  revision: job.pauseRevision,
  addMicroUsd,
  expectedTotalMicroUsd: Number(job.priceMicroUsd) + addMicroUsd,
});

const applied = (totalBudgetMicroUsd: number) => ({
  applied: true as const,
  totalBudgetMicroUsd,
  maxCostMicroUsd: totalBudgetMicroUsd / 2,
});

describe('a job that used the limit its owner accepted', () => {
  let harness: PauseHarness;
  beforeEach(() => {
    harness = makePauseHarness();
  });

  it('waits for its owner by default: no worker, no spending, told as a pause', async () => {
    harness.store.add(limitJob());
    await harness.worker.processNext();

    const job = harness.store.job();
    expect(job).toMatchObject({
      status: PAUSED_BUDGET,
      costMicroUsd: 500n,
      leaseToken: null,
      stopReason: null,
      pauseReason: 'BUDGET_REACHED',
    });
    expect(harness.extend).not.toHaveBeenCalled();
    expect(harness.store.finals).toHaveLength(0);
    // Nothing claims it again.
    expect(await harness.worker.processNext()).toBe(false);
    const view = await ownerOf(harness).views.get('user-1', 'job-1');
    expect(view.pause).toMatchObject({ state: 'PAUSED_BUDGET', pauseId: job.pauseId });
  });

  it('tells with the pause how much can be added now, and nothing when money cannot say', async () => {
    harness.store.add(limitJob());
    await harness.worker.processNext();
    const topUp = { minMicroUsd: 100, maxMicroUsd: 900 };

    const told = await ownerOf(harness, { viewOf: async () => ({ topUp }) }).views.get(
      'user-1',
      'job-1',
    );
    const unknown = await ownerOf(harness, { viewOf: async () => undefined }).views.get(
      'user-1',
      'job-1',
    );

    expect(told.pause?.topUp).toEqual(topUp);
    expect(unknown.pause?.topUp).toBeNull();
  });

  it('tells its owner once that it waits, and writes the pause to the audit log', async () => {
    harness.store.add(limitJob());
    await harness.worker.processNext();
    await harness.pauses.sweep();

    expect(harness.notifyPaused).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'job-1', status: PAUSED_BUDGET }),
    );
    expect(harness.events.audit).toHaveBeenCalledWith(expect.anything(), 'pause');
  });

  it('finishes at once from what it found when that was the choice', async () => {
    harness.store.add(limitJob({ budgetChoice: 'FINISH' }));
    await harness.worker.processNext();

    expect(harness.store.job()).toMatchObject({ status: COMPLETED, stopReason: 'COST_CAP' });
    expect(harness.extend).not.toHaveBeenCalled();
  });

  it('takes the second limit only when the first is used up, once, and asks after that', async () => {
    harness.store.add(
      limitJob({ budgetChoice: 'CONTINUE_TO_SECOND_LIMIT', secondLimitMicroUsd: 1_600n }),
    );
    harness.extend.mockImplementation(async () => {
      expect(harness.store.job().costMicroUsd).toBe(500n);
      return applied(1_600);
    });
    await harness.worker.processNext();

    expect(harness.extend).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        requestId: 'page:user-1:key-0001',
        approvalKey: 'auto:job-1',
        addMicroUsd: 600,
        expectedTotalMicroUsd: 1_600,
      }),
    );
    expect(harness.store.job()).toMatchObject({
      status: QUEUED,
      priceMicroUsd: 1_600n,
      maxCostMicroUsd: 800n,
    });

    await harness.worker.processNext();
    expect(harness.store.job()).toMatchObject({ status: PAUSED_BUDGET, costMicroUsd: 800n });
    expect(harness.extend).toHaveBeenCalledTimes(1);
  });

  it('asks its owner when there is no credit for the second limit, and tries it no more', async () => {
    harness.store.add(
      limitJob({ budgetChoice: 'CONTINUE_TO_SECOND_LIMIT', secondLimitMicroUsd: 1_600n }),
    );
    harness.extend.mockResolvedValue({ applied: false, refusal: 'NO_CREDIT' });
    await harness.worker.processNext();
    await harness.pauses.sweep();

    expect(harness.store.job()).toMatchObject({
      status: PAUSED_BUDGET,
      budgetChoice: 'ASK',
      topUpKey: null,
      priceMicroUsd: 1_000n,
    });
    expect(harness.extend).toHaveBeenCalledTimes(1);
    // Nobody was watching the automatic step, so the owner is told now.
    expect(harness.notifyPaused).toHaveBeenCalledTimes(1);
  });

  it("never lets an owner's money lift the platform's own limit", async () => {
    harness.committed.microUsd = harness.state.settings.platformMonthlyBudgetMicroUsd ?? 0;
    harness.store.add(
      limitJob({ budgetChoice: 'CONTINUE_TO_SECOND_LIMIT', secondLimitMicroUsd: 1_600n }),
    );
    await harness.worker.processNext();

    const job = harness.store.job();
    expect(job.status).toBe(PAUSED_BUDGET);
    await expect(
      ownerOf(harness).decisions.topUp('user-1', 'job-1', answerOf(job, 400)),
    ).rejects.toMatchObject({ code: 'DEEP_RESEARCH_PLATFORM_BUDGET' });
    expect(harness.extend).not.toHaveBeenCalled();
    expect(harness.store.job().status).toBe(PAUSED_BUDGET);
  });

  it('is never asked of a job of the first price rule, or of an administrator', async () => {
    for (const over of [
      { pricePolicyVersion: 1 },
      { pricePolicyVersion: null },
      { billing: ResearchJobBilling.EXEMPT },
    ]) {
      const other = makePauseHarness();
      other.store.add(limitJob(over));
      await other.worker.processNext();
      expect(other.store.job()).toMatchObject({ status: COMPLETED, stopReason: 'COST_CAP' });
    }
  });
});

describe('money is not the answer to a plateau or an outage (M4-3)', () => {
  const settings = makePauseHarness().state.settings;
  const check = (job: ResearchJob) => ({
    settings,
    limits: DEFAULT_DEEP_WORKER_LIMITS,
    bounds: ownBoundsOf(job),
  });
  const plan = initialPlanState({ topic: 'a topic', questions: [] });

  it.each([
    ['nothing new is found', { planState: { ...plan, dryQueries: 500 } }],
    ['the providers are gone', { consecutiveFailures: 500 }],
    ['the searches are used up', { queriesUsed: 100 }],
    ['the pages are used up', { pagesUsed: 8 }],
    ['the time is used up', { activeMs: 30 * 60_000 }],
    ['its owner cancelled', { cancelRequested: true }],
    ['its owner asked to finish', { finishReason: 'FINISHED_BY_USER' }],
  ])('does not ask when %s', (_name, over) => {
    const job = limitJob({ costMicroUsd: 500n, ...(over as Partial<ResearchJob>) });
    expect(pausesAtLimit(job, DeepJobStopReason.COST_CAP, check(job))).toBe(false);
    const healthy = limitJob({ costMicroUsd: 500n });
    expect(pausesAtLimit(healthy, DeepJobStopReason.COST_CAP, check(healthy))).toBe(true);
  });

  it.each([
    DeepJobStopReason.SATURATED,
    DeepJobStopReason.NO_NEW_QUERIES,
    DeepJobStopReason.PROVIDERS_UNAVAILABLE,
    DeepJobStopReason.NO_SEARCH_PROVIDER,
  ])('does not ask a job that stopped with %s', (reason) => {
    const job = limitJob({ costMicroUsd: 500n });
    expect(pausesAtLimit(job, reason, check(job))).toBe(false);
  });
});

describe("the owner's answers", () => {
  const paused = async (allowance?: { settle: Mock }) => {
    const harness = makePauseHarness(allowance);
    harness.store.add(limitJob());
    await harness.worker.processNext();
    return { harness, job: harness.store.job(), ...ownerOf(harness) };
  };

  it('adds money and goes on; the same approval twice is one ask', async () => {
    const { harness, job, decisions } = await paused();
    harness.extend.mockResolvedValue(applied(1_400));
    const dto = answerOf(job, 400);

    await expect(decisions.topUp('user-1', 'job-1', dto)).resolves.toMatchObject({
      status: QUEUED,
    });
    await decisions.topUp('user-1', 'job-1', dto);

    expect(harness.extend).toHaveBeenCalledExactlyOnceWith({
      userId: 'user-1',
      requestId: 'page:user-1:key-0001',
      pauseId: job.pauseId,
      approvalKey: job.pauseId,
      addMicroUsd: 400,
      expectedTotalMicroUsd: 1_400,
    });
    expect(harness.events.audit).toHaveBeenCalledWith(expect.anything(), 'top_up');
    await harness.worker.processNext();
    expect(harness.store.job()).toMatchObject({ status: PAUSED_BUDGET, costMicroUsd: 700n });
  });

  it('stays in EXTENDING without an answer and asks again with the SAME key', async () => {
    const { harness, job, decisions } = await paused();
    harness.extend.mockRejectedValueOnce(new DeepAllowanceUnavailableError('no answer'));
    await expect(decisions.topUp('user-1', 'job-1', answerOf(job, 400))).resolves.toMatchObject({
      status: EXTENDING,
    });

    harness.extend.mockResolvedValue(applied(1_400));
    await harness.pauses.sweep();

    const [first, second] = harness.extend.mock.calls;
    expect(second).toEqual(first);
    expect(harness.store.job()).toMatchObject({ status: QUEUED, priceMicroUsd: 1_400n });
  });

  it('says there is no credit and keeps the same deadline under a new pause', async () => {
    const { harness, job, decisions } = await paused();
    harness.extend.mockResolvedValue({ applied: false, refusal: 'NO_CREDIT' });

    await expect(decisions.topUp('user-1', 'job-1', answerOf(job, 400))).rejects.toMatchObject({
      code: 'DEEP_RESEARCH_NO_CREDIT_OR_LIMIT',
    });
    const after = harness.store.job();
    expect(after).toMatchObject({
      status: PAUSED_BUDGET,
      decisionDeadlineAt: job.decisionDeadlineAt,
    });
    expect(after.pauseId).not.toBe(job.pauseId);
  });

  it('says that the account or the plan does not allow it any more', async () => {
    const { harness, job, decisions } = await paused();
    harness.extend.mockResolvedValue({ applied: false, refusal: 'NOT_ALLOWED' });

    await expect(decisions.topUp('user-1', 'job-1', answerOf(job, 400))).rejects.toMatchObject({
      code: 'DEEP_RESEARCH_NOT_ON_PLAN',
    });
    expect(harness.store.job().status).toBe(PAUSED_BUDGET);
  });

  it('refuses another person, an older pause and a total the person did not see', async () => {
    const { harness, job, decisions } = await paused();
    const dto = answerOf(job, 400);
    await expect(decisions.topUp('user-2', 'job-1', dto)).rejects.toMatchObject({ status: 404 });
    await expect(decisions.finish('user-2', 'job-1', {})).rejects.toMatchObject({ status: 404 });
    for (const wrong of [
      { ...dto, revision: dto.revision - 1 },
      { ...dto, pauseId: '00000000-0000-4000-8000-000000000000' },
      { ...dto, expectedTotalMicroUsd: dto.expectedTotalMicroUsd + 1 },
    ]) {
      await expect(decisions.topUp('user-1', 'job-1', wrong)).rejects.toMatchObject({
        code: 'DEEP_RESEARCH_PAUSE_DECIDED',
      });
    }
    await expect(decisions.finish('user-1', 'job-1', {})).rejects.toMatchObject({ status: 409 });
    expect(harness.extend).not.toHaveBeenCalled();
    expect(harness.store.job()).toEqual(job);
  });

  it('finishes a paused job without another search, and settles once', async () => {
    const settle = vi.fn(async () => {});
    const { harness, job, decisions } = await paused({ settle });
    const searches = harness.executeExpansion.mock.calls.length;
    const dto = { pauseId: job.pauseId as string, revision: job.pauseRevision };

    await decisions.finish('user-1', 'job-1', dto);
    await decisions.finish('user-1', 'job-1', dto);

    expect(harness.store.job()).toMatchObject({
      status: COMPLETED,
      stopReason: 'FINISHED_BY_USER',
    });
    expect(harness.executeExpansion).toHaveBeenCalledTimes(searches);
    expect(settle).toHaveBeenCalledTimes(1);
  });

  it('cancels a paused job, also while its top-up is being asked, and settles once', async () => {
    const settle = vi.fn(async () => {});
    const { harness, job, decisions, views } = await paused({ settle });
    harness.extend.mockRejectedValue(new DeepAllowanceUnavailableError('no answer'));
    await decisions.topUp('user-1', 'job-1', answerOf(job, 400));

    await views.cancel('user-1', 'job-1');
    await views.cancel('user-1', 'job-1');
    harness.extend.mockResolvedValue(applied(1_400));
    await harness.pauses.sweep();

    expect(harness.store.job()).toMatchObject({ status: CANCELLED, priceMicroUsd: 1_000n });
    expect(settle).toHaveBeenCalledTimes(1);
  });

  it('finishes a job that still searches: a running one stops before its next search', async () => {
    const harness = makePauseHarness();
    harness.store.add(limitJob({ maxCostMicroUsd: 100_000n }));
    const { decisions } = ownerOf(harness);
    await expect(decisions.finish('user-1', 'job-1', {})).rejects.toMatchObject({
      code: 'DEEP_RESEARCH_NOTHING_TO_FINISH',
    });
    const search = harness.executeExpansion.getMockImplementation() as (
      ...input: unknown[]
    ) => Promise<unknown>;
    let sent = 0;
    harness.executeExpansion.mockImplementation(async (...input: unknown[]) => {
      sent += 1;
      if (sent === 7) await decisions.finish('user-1', 'job-1', {});
      return search(...input);
    });
    await harness.worker.processNext();

    expect(harness.store.job()).toMatchObject({
      status: COMPLETED,
      stopReason: 'FINISHED_BY_USER',
    });
    // The search under way may end; no further one starts.
    expect(sent).toBe(7);
  });

  it('does not finish a job of the first price rule', async () => {
    const harness = makePauseHarness();
    harness.store.add(limitJob({ pricePolicyVersion: 1, queriesUsed: 3 }));
    await expect(ownerOf(harness).decisions.finish('user-1', 'job-1', {})).rejects.toMatchObject({
      code: 'DEEP_RESEARCH_PAUSE_DECIDED',
    });
    expect(harness.store.job().finishReason).toBeNull();
  });
});

describe('the 24 hours of a pause (DR-209)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const pausedAt20Hours = async (settle = vi.fn(async () => {})) => {
    const harness = makePauseHarness({ settle });
    harness.store.add(limitJob({ expiresAt: new Date(START.getTime() + 24 * HOUR) }));
    vi.setSystemTime(START.getTime() + 20 * HOUR);
    await harness.worker.processNext();
    expect(harness.store.job().status).toBe(PAUSED_BUDGET);
    return { harness, settle, pausedAt: START.getTime() + 20 * HOUR };
  };

  it('waits at 23:59:59 and finishes from what it has at 24:00:01', async () => {
    const { harness, settle, pausedAt } = await pausedAt20Hours();
    vi.setSystemTime(pausedAt + 24 * HOUR - 1_000);
    await harness.pauses.sweep();
    expect(harness.store.job().status).toBe(PAUSED_BUDGET);

    vi.setSystemTime(pausedAt + 24 * HOUR + 1_000);
    await harness.pauses.sweep();
    await harness.pauses.sweep();
    expect(harness.store.job()).toMatchObject({ status: COMPLETED, stopReason: 'COST_CAP' });
    expect(harness.extend).not.toHaveBeenCalled();
    expect(settle).toHaveBeenCalledTimes(1);
  });

  it('gives its worker slot to another job meanwhile', async () => {
    const { harness } = await pausedAt20Hours();
    harness.state.settings.maxConcurrentJobs = 1;
    harness.store.add(
      limitJob({ id: 'job-2', runId: 'run-2', expiresAt: new Date(Date.now() + 24 * HOUR) }),
    );
    expect(await harness.worker.processNext()).toBe(true);
    expect(harness.store.job('job-2').costMicroUsd).toBe(500n);
  });

  it('does not count the pause against its lifetime: resumed after 23 hours it still searches', async () => {
    const { harness, pausedAt } = await pausedAt20Hours();
    const { decisions } = ownerOf(harness);
    harness.extend.mockResolvedValue(applied(1_400));
    vi.setSystemTime(pausedAt + 23 * HOUR);
    await decisions.topUp('user-1', 'job-1', answerOf(harness.store.job(), 400));

    expect(harness.store.job().expiresAt.getTime()).toBe(START.getTime() + 47 * HOUR);
    await harness.worker.processNext();
    expect(harness.store.job()).toMatchObject({ status: PAUSED_BUDGET, costMicroUsd: 700n });
  });

  it('takes no approval after the deadline', async () => {
    const { harness, pausedAt } = await pausedAt20Hours();
    const { decisions } = ownerOf(harness);
    vi.setSystemTime(pausedAt + 24 * HOUR);
    await expect(
      decisions.topUp('user-1', 'job-1', answerOf(harness.store.job(), 400)),
    ).rejects.toMatchObject({ code: 'DEEP_RESEARCH_PAUSE_DECIDED' });
    expect(harness.extend).not.toHaveBeenCalled();
  });
});
