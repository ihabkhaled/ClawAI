import { DEEP_RESEARCH_LANGUAGES, DeepResearchLanguageScope } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchJobStatus } from '../../../generated/prisma';
import { DEEP_JOB_DEFAULT_SETTINGS } from '../constants/deep-research.constants';
import { DEEP_SCOPE_LANGUAGE_BATCH } from '../constants/deep-research-scope.constants';
import { DeepJobGapsManager } from '../managers/deep-job-gaps.manager';
import { DeepJobPlannerManager } from '../managers/deep-job-planner.manager';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import { leaseUntilFor } from '../utilities/deep-job-limits.utility';
import { emptyPlanState } from '../utilities/deep-job-plan-state.utility';
import { DEFAULT_DEEP_PLANNER_LIMITS } from '../utilities/deep-planner-limits.utility';
import { DEFAULT_DEEP_WORKER_LIMITS } from '../utilities/deep-worker-limits.utility';
import { FakeJobStore, makeJob } from './deep-research-harness';
import type { DeepPlanSave, DeepResearchPlanDocument } from '../types/deep-planner.types';
import type { DeepJobSliceContext } from '../types/deep-research.types';

const START = new Date('2026-12-31T10:00:00.000Z');
const { searchIntervalMs } = DEEP_JOB_DEFAULT_SETTINGS;
const CALL_MS = DEFAULT_DEEP_PLANNER_LIMITS.planCallTimeoutMs;
/** One call for the plan, then one for every batch of languages the plan has no search for. */
const LANGUAGE_CALLS = Math.ceil((DEEP_RESEARCH_LANGUAGES.length - 1) / DEEP_SCOPE_LANGUAGE_BATCH);

/** The real planner on a job another worker keeps trying to take. Every model call uses its whole time limit. */
function build(duringCall: (store: FakeJobStore, nth: number) => void = () => {}) {
  const store = new FakeJobStore();
  const job = store.add(
    makeJob({
      status: ResearchJobStatus.RUNNING,
      leaseToken: 'worker-1',
      leaseUntil: leaseUntilFor(searchIntervalMs),
      planState: {
        ...emptyPlanState(),
        scope: { languageScope: DeepResearchLanguageScope.ALL },
      } as never,
    }),
  );
  const takenOver: string[] = [];
  const pass = async (): Promise<void> => {
    vi.setSystemTime(Date.now() + CALL_MS);
    const now = new Date();
    const taken = await store.claimNext('worker-2', now, leaseUntilFor(searchIntervalMs, now), 1);
    if (taken !== null) takenOver.push(taken.id);
  };
  const call = vi.fn(async () => {
    duringCall(store, call.mock.calls.length);
    await pass();
    return { content: JSON.stringify({ reportLanguage: 'en', queries: [] }), spend: {} };
  });
  const models = { open: vi.fn(async () => ({})), call };
  const savePlan = vi.fn(async (input: DeepPlanSave) => {
    const held = store.job(input.jobId);
    return held.leaseToken === input.leaseToken ? held : null;
  });
  const evidence = {
    saveStage: vi.fn(async () => true),
    catalogRows: vi.fn(async () => []),
    evidenceTexts: vi.fn(async () => []),
    savePlan,
  };
  const context = {
    job,
    leaseToken: 'worker-1',
    settings: DEEP_JOB_DEFAULT_SETTINGS,
    limits: DEFAULT_DEEP_WORKER_LIMITS,
  } as unknown as DeepJobSliceContext;
  const planner = new DeepJobPlannerManager(
    models as never,
    evidence as never,
    new DeepPlannerLimitsService(),
    store as never,
  );
  return { store, job, call, savePlan, takenOver, planner, context, models, evidence, pass };
}

describe('the lease while a job is planned in every language', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: START, toFake: ['Date'] });
  });
  afterEach(() => vi.useRealTimers());

  it('is renewed, so no other worker takes the job and pays for the same plan', async () => {
    const t = build();

    const planned = await t.planner.ensure(t.context);

    // The whole of it is longer than one lease: without a renewal the second worker gets the job.
    expect(Date.now() - START.getTime()).toBeGreaterThan(
      leaseUntilFor(searchIntervalMs, START).getTime() - START.getTime(),
    );
    expect(t.takenOver).toEqual([]);
    expect(t.call).toHaveBeenCalledTimes(1 + LANGUAGE_CALLS);
    expect(planned).not.toBeNull();
    expect(t.store.job()).toMatchObject({ leaseToken: 'worker-1', resumeCount: 0 });
  });

  it('pays for no further call once the job belongs to another worker', async () => {
    const t = build((store, nth) => {
      if (nth === 2) store.jobs.set('job-1', { ...store.job(), leaseToken: 'worker-2' });
    });

    await expect(t.planner.ensure(t.context)).resolves.toBeNull();

    expect(t.call).toHaveBeenCalledTimes(2);
    expect(t.store.job().leaseToken).toBe('worker-2');
  });

  it.each([
    ['cancel', { cancelRequested: true }],
    ['finish now', { finishReason: 'FINISHED_BY_USER' }],
  ])('pays for no further call after a %s, and keeps the job', async (_name, wish) => {
    const t = build((store, nth) => {
      if (nth === 1) store.jobs.set('job-1', { ...store.job(), ...wish });
    });

    await expect(t.planner.ensure(t.context)).resolves.not.toBeNull();

    expect(t.call).toHaveBeenCalledTimes(1);
    expect(t.savePlan).toHaveBeenCalledTimes(1);
  });

  it('is asked for again before the paid call of a gap round', async () => {
    const t = build();
    const gaps = new DeepJobGapsManager(t.models as never, t.evidence as never);
    const plan = {
      subQuestions: ['Who pays for recycling solar panels'],
      queries: [],
      reserve: [],
      languages: ['en'],
      gapRounds: 0,
    } as unknown as DeepResearchPlanDocument;
    const round = (keepLease: () => Promise<boolean>) =>
      gaps.round(t.job, 'worker-1', plan, DEFAULT_DEEP_PLANNER_LIMITS, keepLease);

    await round(async () => false);
    expect(t.call).not.toHaveBeenCalled();
    await round(async () => true);
    expect(t.call).toHaveBeenCalledTimes(1);
  });
});
