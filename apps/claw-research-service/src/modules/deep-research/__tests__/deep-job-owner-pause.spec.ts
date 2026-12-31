import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { ResearchJobBilling, ResearchJobStatus } from '../../../generated/prisma';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepDisclosureService } from '../services/deep-disclosure.service';
import { DeepJobDecisionsService } from '../services/deep-job-decisions.service';
import { DeepResearchJobsService } from '../services/deep-research-jobs.service';
import { planStateOf } from '../utilities/deep-job-plan-state.utility';
import { settleDecisionOf } from '../utilities/deep-job-settlement.utility';
import { limitJob, makePauseHarness, type PauseHarness } from './deep-job-pause-harness';

vi.hoisted(() => {
  process.env['ENCRYPTION_KEY'] = 'ab'.repeat(32);
});

vi.mock('../constants/deep-price-policy.constants', async (original) => ({
  ...(await original<object>()),
  DEEP_IMPLEMENTED_PRICE_POLICIES: [1, 2],
}));

const { QUEUED, RUNNING, PAUSED_OWNER, PAUSED_BUDGET, CANCELLED, FAILED } = ResearchJobStatus;
const HOUR = 3_600_000;
const START = new Date('2026-12-31T10:00:00.000Z');
const UNAVAILABLE = { status: 409, code: 'DEEP_RESEARCH_PAUSE_UNAVAILABLE' };
const DECIDED = { status: 409, code: 'DEEP_RESEARCH_PAUSE_DECIDED' };

/** The owner's side: the decision, cancel and view services on the same in-memory jobs. */
function ownerOf(harness: PauseHarness, disclosure?: DeepDisclosureService) {
  const { store, finalizer, pauses, tuning } = harness;
  const reader = {
    get: (definition: { key: string; default: unknown }) =>
      tuning[definition.key] ?? definition.default,
  } as never;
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
    reader,
    undefined,
    undefined,
    pauses,
  );
  const decisions = new DeepJobDecisionsService(
    store as never,
    views,
    pauses,
    finalizer,
    undefined,
    reader,
    disclosure,
  );
  return { views, decisions };
}

function switchOn(harness: PauseHarness, over: Record<string, number> = {}): void {
  Object.assign(harness.tuning, { 'research.deepJob.ownerPauseEnabled': true, ...over });
}

describe('an owner pausing their own job', () => {
  let harness: PauseHarness;
  let settle: Mock;
  beforeEach(() => {
    vi.useFakeTimers({ now: START, toFake: ['Date'] });
    settle = vi.fn(async () => {});
    harness = makePauseHarness({ settle });
  });
  afterEach(() => vi.useRealTimers());

  const add = (over: Parameters<typeof limitJob>[0] = {}) =>
    harness.store.add(
      limitJob({
        maxCostMicroUsd: 100_000n,
        maxQueries: 8,
        expiresAt: new Date(START.getTime() + 24 * HOUR),
        ...over,
      }),
    );
  const answer = () => {
    const job = harness.store.job();
    return { pauseId: job.pauseId as string, revision: job.pauseRevision };
  };
  /** Pauses the job while its worker is inside its first search. */
  const pauseDuringFirstSearch = async () => {
    const { decisions, views } = ownerOf(harness);
    const answered = harness.executeExpansion.getMockImplementation() as never as (
      ...args: unknown[]
    ) => Promise<never>;
    let seen: unknown;
    harness.executeExpansion.mockImplementationOnce((async (...args: unknown[]) => {
      seen = await decisions.pause('user-1', 'job-1');
      return answered(...args);
    }) as never);
    await harness.worker.processNext();
    return { decisions, views, seen };
  };

  it('is off by default: nothing changes and no button is offered', async () => {
    add();
    const { decisions, views } = ownerOf(harness);
    await expect(decisions.pause('user-1', 'job-1')).rejects.toMatchObject(UNAVAILABLE);
    expect(harness.store.job()).toMatchObject({ status: QUEUED, ownerPauseRequested: false });
    expect(await views.get('user-1', 'job-1')).not.toHaveProperty('canPause');
  });

  it('pauses a waiting job at once, with a deadline, and no worker takes it', async () => {
    switchOn(harness);
    add();
    const { decisions, views } = ownerOf(harness);
    expect(await views.get('user-1', 'job-1')).toMatchObject({ canPause: true });
    const view = await decisions.pause('user-1', 'job-1');
    expect(view).toMatchObject({
      status: PAUSED_OWNER,
      pause: {
        reason: 'OWNER',
        deadlineAt: new Date(START.getTime() + 24 * HOUR).toISOString(),
      },
    });
    expect(harness.store.job()).toMatchObject({ ownerPauses: 1, leaseToken: null });
    expect(await harness.worker.processNext()).toBe(false);
    expect(harness.executeExpansion).not.toHaveBeenCalled();
    // A second press is the same pause, not another one.
    await decisions.pause('user-1', 'job-1');
    expect(harness.store.job().ownerPauses).toBe(1);
  });

  it('lets a running slice finish and book its searches, then stops', async () => {
    switchOn(harness);
    add();
    const { seen, views } = await pauseDuringFirstSearch();
    expect(seen).toMatchObject({ status: RUNNING, pauseRequested: true });
    const job = harness.store.job();
    expect(job.status).toBe(PAUSED_OWNER);
    expect(job.queriesUsed).toBeGreaterThan(0);
    expect(job.queriesUsed).toBeLessThan(8);
    expect(job.costMicroUsd).toBe(BigInt(harness.executeExpansion.mock.calls.length * 100));
    expect(await views.get('user-1', 'job-1')).not.toHaveProperty('pauseRequested');
    expect(settle).not.toHaveBeenCalled();
  });

  it('resumes without a new charge; the paused time does not count', async () => {
    switchOn(harness);
    add();
    const { decisions, views } = await pauseDuringFirstSearch();
    const dto = answer();
    const searches = harness.executeExpansion.mock.calls.length;
    vi.setSystemTime(START.getTime() + 5 * HOUR);
    const view = await decisions.resume('user-1', 'job-1', dto);
    expect(view.status).toBe(QUEUED);
    expect(harness.store.job().expiresAt).toEqual(new Date(START.getTime() + 29 * HOUR));
    expect(await views.get('user-1', 'job-1')).toMatchObject({
      expiresAt: new Date(START.getTime() + 29 * HOUR).toISOString(),
    });
    // The same answer again changes nothing.
    await expect(decisions.resume('user-1', 'job-1', dto)).resolves.toMatchObject({
      status: QUEUED,
    });
    await harness.worker.processNext();
    expect(harness.executeExpansion.mock.calls.length).toBeGreaterThan(searches);
    expect(harness.extend).not.toHaveBeenCalled();
    expect(harness.store.job().priceMicroUsd).toBe(1_000n);
    // Both are audited; the owner asked for this pause, so they are not told about it.
    expect(harness.events.audit).toHaveBeenCalledWith(expect.anything(), 'pause');
    expect(harness.events.audit).toHaveBeenCalledWith(expect.anything(), 'resume');
    expect(harness.notifyPaused).not.toHaveBeenCalled();
  });

  it('shows what is left and takes a new focus without moving any money', async () => {
    switchOn(harness);
    add();
    const { decisions, views } = await pauseDuringFirstSearch();
    const before = harness.store.job();
    const dto = { ...answer(), focus: 'only the costs in Egypt' };
    expect(await views.get('user-1', 'job-1')).toMatchObject({
      redirect: { searches: 8 - before.queriesUsed, pages: expect.any(Number) },
    });
    const view = await decisions.resume('user-1', 'job-1', dto);
    expect(view.status).toBe(QUEUED);
    expect(view).not.toHaveProperty('redirect');
    const after = harness.store.job();
    expect(after).toMatchObject({
      focus: dto.focus,
      researchPlan: null,
      queriesUsed: before.queriesUsed,
      costMicroUsd: before.costMicroUsd,
      priceMicroUsd: before.priceMicroUsd,
      maxCostMicroUsd: before.maxCostMicroUsd,
    });
    const state = planStateOf(after.planState);
    expect(state).toMatchObject({ pending: [], inflight: [], replan: { gapRounds: 0 } });
    expect(state.used).toEqual(planStateOf(before.planState).used);
    expect(harness.extend).not.toHaveBeenCalled();
    expect(harness.events.audit).toHaveBeenCalledWith(expect.anything(), 'redirect');
    // The same answer once more is safe; another focus from the same pause is too late.
    await expect(decisions.resume('user-1', 'job-1', dto)).resolves.toMatchObject({
      status: QUEUED,
    });
    await expect(
      decisions.resume('user-1', 'job-1', { ...dto, focus: 'something else' }),
    ).rejects.toMatchObject(DECIDED);
    expect(harness.store.job().focus).toBe(dto.focus);
  });

  it('keeps the plan when the focus did not change', async () => {
    switchOn(harness);
    add({ focus: 'costs' });
    const { decisions } = await pauseDuringFirstSearch();
    await decisions.resume('user-1', 'job-1', { ...answer(), focus: 'costs' });
    expect(planStateOf(harness.store.job().planState).replan).toBeUndefined();
    expect(harness.events.audit).toHaveBeenCalledWith(expect.anything(), 'resume');
  });

  it('refuses a new focus while the switch is off, and the job stays paused', async () => {
    switchOn(harness);
    add();
    const { decisions, views } = ownerOf(harness);
    await decisions.pause('user-1', 'job-1');
    delete harness.tuning['research.deepJob.ownerPauseEnabled'];
    expect(await views.get('user-1', 'job-1')).not.toHaveProperty('redirect');
    await expect(
      decisions.resume('user-1', 'job-1', { ...answer(), focus: 'costs' }),
    ).rejects.toMatchObject(UNAVAILABLE);
    expect(harness.store.job()).toMatchObject({ status: PAUSED_OWNER, focus: null });
  });

  it('asks for consent for a sensitive new focus, for exactly that text, before the job moves', async () => {
    switchOn(harness, { 'research.deepJob.disclosureCheckEnabled': true as never });
    add();
    const records: Array<{ inputHash: string }> = [];
    const disclosure = new DeepDisclosureService(
      {
        record: async (row: { inputHash: string }) => {
          expect(harness.store.job().status).toBe(PAUSED_OWNER);
          records.push(row);
        },
      } as never,
      {
        get: (definition: { key: string; default: unknown }) =>
          harness.tuning[definition.key] ?? definition.default,
      } as never,
    );
    const { decisions } = ownerOf(harness, disclosure);
    await decisions.pause('user-1', 'job-1');
    const focus = 'write to someone@example.com about it';
    const dto = { ...answer(), focus };
    await expect(decisions.resume('user-1', 'job-1', dto)).rejects.toMatchObject({
      code: 'DEEP_DISCLOSURE_CONSENT_REQUIRED',
    });
    expect(harness.store.job().status).toBe(PAUSED_OWNER);
    const job = harness.store.job();
    const { revision } = disclosure.check({ topic: job.topic, questions: job.questions, focus });
    await decisions.resume('user-1', 'job-1', {
      ...dto,
      disclosureConsent: { revision, locale: 'en' },
    });
    expect(records).toMatchObject([{ inputHash: revision }]);
    expect(harness.store.job()).toMatchObject({ status: QUEUED, focus });
  });

  it('may still be resumed after the switch is turned off', async () => {
    switchOn(harness);
    add();
    const { decisions } = ownerOf(harness);
    await decisions.pause('user-1', 'job-1');
    delete harness.tuning['research.deepJob.ownerPauseEnabled'];
    await expect(decisions.resume('user-1', 'job-1', answer())).resolves.toMatchObject({
      status: QUEUED,
    });
  });

  it('allows only so many pauses per job', async () => {
    switchOn(harness, { 'research.deepJob.ownerPausesPerJob': 2 });
    add();
    const { decisions, views } = ownerOf(harness);
    for (let round = 0; round < 2; round += 1) {
      await decisions.pause('user-1', 'job-1');
      await decisions.resume('user-1', 'job-1', answer());
    }
    expect(await views.get('user-1', 'job-1')).not.toHaveProperty('canPause');
    await expect(decisions.pause('user-1', 'job-1')).rejects.toMatchObject(UNAVAILABLE);
  });

  it('is finished from what was found when nobody resumes in time, and settled once', async () => {
    switchOn(harness, { 'research.deepJob.ownerPauseMaxHours': 2 });
    add();
    const { decisions } = await pauseDuringFirstSearch();
    const dto = answer();
    vi.setSystemTime(START.getTime() + 2 * HOUR - 1_000);
    await harness.pauses.sweep();
    expect(harness.store.job().status).toBe(PAUSED_OWNER);
    vi.setSystemTime(START.getTime() + 2 * HOUR);
    await harness.pauses.sweep();
    await harness.pauses.sweep();
    expect(harness.store.job()).toMatchObject({ stopReason: DeepJobStopReason.FINISHED_BY_USER });
    expect(harness.store.job().finishedAt).not.toBeNull();
    expect(settle).toHaveBeenCalledTimes(1);
    await expect(decisions.resume('user-1', 'job-1', dto)).rejects.toMatchObject(DECIDED);
  });

  it('paused in its last hour and never resumed, ends at its own deadline and not a day later', async () => {
    // The lifetime is moved by a pause on purpose (brief section 3); what bounds the job is the pause's deadline.
    switchOn(harness);
    add({ expiresAt: new Date(START.getTime() + HOUR) });
    await pauseDuringFirstSearch();
    for (const hours of [2, 12, 23]) {
      vi.setSystemTime(START.getTime() + hours * HOUR);
      expect(await harness.worker.processNext()).toBe(false);
      await harness.pauses.sweep();
      expect(harness.store.job().status).toBe(PAUSED_OWNER);
    }
    const searches = harness.executeExpansion.mock.calls.length;
    vi.setSystemTime(START.getTime() + 24 * HOUR);
    await harness.pauses.sweep();
    expect(harness.store.job().finishedAt).not.toBeNull();
    expect(harness.executeExpansion.mock.calls.length).toBe(searches);
    expect(settle).toHaveBeenCalledTimes(1);
  });

  it('gives the money back when it lapses before any search', async () => {
    switchOn(harness);
    add();
    await ownerOf(harness).decisions.pause('user-1', 'job-1');
    vi.setSystemTime(START.getTime() + 24 * HOUR);
    await harness.pauses.sweep();
    expect(harness.store.job().status).toBe(FAILED);
    expect(settle).toHaveBeenCalledWith(expect.objectContaining({ settlement: 'RELEASE' }));
  });

  it('cancelled while paused, is charged as a cancel', async () => {
    switchOn(harness);
    add();
    const { views } = await pauseDuringFirstSearch();
    const spent = Number(harness.store.job().costMicroUsd);
    expect(spent).toBeGreaterThan(0);
    await views.cancel('user-1', 'job-1');
    expect(harness.store.job()).toMatchObject({
      status: CANCELLED,
      stopReason: DeepJobStopReason.CANCELLED_BY_USER,
    });
    expect(settle).toHaveBeenCalledTimes(1);
    // Exactly the work done before the pause: waiting costs nothing.
    expect(settle).toHaveBeenCalledWith(
      expect.objectContaining({ settlement: 'CONSUME', spentMicroUsd: spent }),
    );
    // Consumed, as any cancel after a search: a pause changes nothing about what a cancel costs.
    expect(settleDecisionOf(harness.store.job())).toEqual({
      settlement: 'CONSUME',
      cause: 'CANCELLED_BY_OWNER',
    });
  });

  it('cancelled while paused before any search, is charged nothing', async () => {
    switchOn(harness);
    add();
    const { decisions, views } = ownerOf(harness);
    await decisions.pause('user-1', 'job-1');
    await views.cancel('user-1', 'job-1');
    await views.cancel('user-1', 'job-1');
    expect(harness.store.job()).toMatchObject({ status: CANCELLED, costMicroUsd: 0n });
    expect(harness.executeExpansion).not.toHaveBeenCalled();
    expect(settle).toHaveBeenCalledTimes(1);
    expect(settle).toHaveBeenCalledWith(
      expect.objectContaining({ settlement: 'CONSUME', spentMicroUsd: 0 }),
    );
  });

  it('a cancel that arrives while the pause is waiting for the slice wins', async () => {
    switchOn(harness);
    add();
    const { decisions, views } = ownerOf(harness);
    harness.executeExpansion.mockImplementationOnce((async () => {
      await decisions.pause('user-1', 'job-1');
      await views.cancel('user-1', 'job-1');
      return { results: [] };
    }) as never);
    await harness.worker.processNext();
    expect(harness.store.job().status).toBe(CANCELLED);
  });

  it('can be finished now, with the pause it was shown, and never with nothing found', async () => {
    switchOn(harness);
    add();
    const { decisions } = ownerOf(harness);
    await decisions.pause('user-1', 'job-1');
    await expect(decisions.finish('user-1', 'job-1', answer())).rejects.toMatchObject({
      code: 'DEEP_RESEARCH_NOTHING_TO_FINISH',
    });
    harness.store.jobs.set('job-1', { ...harness.store.job(), queriesUsed: 1 });
    await expect(decisions.finish('user-1', 'job-1', {})).rejects.toMatchObject(DECIDED);
    await decisions.finish('user-1', 'job-1', answer());
    expect(harness.store.job().stopReason).toBe(DeepJobStopReason.FINISHED_BY_USER);
    expect(harness.executeExpansion).not.toHaveBeenCalled();
  });

  it('takes no money while paused', async () => {
    switchOn(harness);
    add();
    const { decisions } = ownerOf(harness);
    await decisions.pause('user-1', 'job-1');
    await expect(
      decisions.topUp('user-1', 'job-1', {
        ...answer(),
        addMicroUsd: 400,
        expectedTotalMicroUsd: 1_400,
      }),
    ).rejects.toMatchObject(DECIDED);
    expect(harness.extend).not.toHaveBeenCalled();
  });

  it('is refused for a job without an accepted limit, a finishing job and a stranger', async () => {
    switchOn(harness);
    add({ pricePolicyVersion: 1, billing: ResearchJobBilling.INCLUDED });
    const { decisions, views } = ownerOf(harness);
    await expect(decisions.pause('user-1', 'job-1')).rejects.toMatchObject(UNAVAILABLE);
    expect(await views.get('user-1', 'job-1')).not.toHaveProperty('canPause');
    add({ finishReason: DeepJobStopReason.FINISHED_BY_USER });
    await expect(decisions.pause('user-1', 'job-1')).rejects.toMatchObject(UNAVAILABLE);
    await expect(decisions.pause('user-2', 'job-1')).rejects.toMatchObject({ status: 404 });
    await expect(
      decisions.resume('user-2', 'job-1', {
        pauseId: '4b8f7c2e-7d0a-4a57-9a4e-0f6f0c1e2d3a',
        revision: 0,
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('is dropped by a money pause, so a top-up does not leave the job paused again', async () => {
    switchOn(harness);
    add({ maxCostMicroUsd: 200n });
    await pauseDuringFirstSearch();
    // The limit ran out in the same slice: whichever pause came, no wish stays on the row.
    const job = harness.store.job();
    expect([PAUSED_OWNER, PAUSED_BUDGET]).toContain(job.status);
    expect(job.ownerPauseRequested).toBe(false);
  });
});
