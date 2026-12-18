import { describe, expect, it, vi } from 'vitest';

import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepJobStep } from '../enums/deep-job-step.enum';
import { DeepJobSliceManager } from '../managers/deep-job-slice.manager';
import { DEFAULT_DEEP_PLANNER_LIMITS } from '../utilities/deep-planner-limits.utility';
import type { DeepJobSliceContext } from '../types/deep-research.types';
import { DEEP_JOB_DEFAULT_SETTINGS } from '../constants/deep-research.constants';
import { DEFAULT_DEEP_WORKER_LIMITS } from '../utilities/deep-worker-limits.utility';
import { makeJob } from './deep-research-harness';

vi.mock('../utilities/deep-plan-document.utility', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  planDocumentOf: () => ({ subQuestions: ['first question'] }),
}));

const LIMIT_MS = 20 * 60_000;

/** A slice manager whose only real parts are the concluding steps; `step` answers a stop for the given reason. */
function build(activeMs: number, reason: DeepJobStopReason) {
  const job = makeJob({ maxMinutes: 20, activeMs, id: 'job-time' });
  const notes = { run: vi.fn(async () => ({ lost: false, written: 0 })) };
  const gaps = { round: vi.fn(async () => null) };
  const jobs = {
    findById: vi.fn(async () => job),
    heartbeat: vi.fn(async () => job),
    checkpoint: vi.fn(async () => job),
  };
  const manager = new DeepJobSliceManager(
    jobs as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    notes as never,
    gaps as never,
    { saveStage: vi.fn(async () => true) } as never,
    { current: () => DEFAULT_DEEP_PLANNER_LIMITS } as never,
  );
  vi.spyOn(manager as unknown as { step: () => unknown }, 'step').mockResolvedValue({
    step: DeepJobStep.STOP,
    job,
    reason,
  });
  const context = {
    job,
    leaseToken: 'lease',
    settings: DEEP_JOB_DEFAULT_SETTINGS,
    limits: DEFAULT_DEEP_WORKER_LIMITS,
    startedAt: Date.now(),
  } as unknown as DeepJobSliceContext;
  return { manager, context, notes, gaps, jobs };
}

describe('a job that has used its time limit', () => {
  it('gives the notes step only the grace, counts it, and starts no gap round', async () => {
    const { manager, context, notes, gaps, jobs } = build(
      LIMIT_MS,
      DeepJobStopReason.NO_NEW_QUERIES,
    );
    const result = await manager.run(context);
    expect(result).toMatchObject({
      step: DeepJobStep.STOP,
      reason: DeepJobStopReason.NO_NEW_QUERIES,
    });
    const limits = (notes.run.mock.calls[0] as unknown[])[3] as { notesStageSeconds: number };
    expect(limits.notesStageSeconds).toBe(DEFAULT_DEEP_PLANNER_LIMITS.notesTimeGraceSeconds);
    expect(gaps.round).not.toHaveBeenCalled();
    expect(jobs.checkpoint).toHaveBeenCalledWith(
      expect.objectContaining({ add: { activeMs: expect.any(Number) } }),
    );
  });

  it('never gives the notes step more than its stage budget while time is left', async () => {
    const { manager, context, notes, gaps } = build(0, DeepJobStopReason.NO_NEW_QUERIES);
    await manager.run(context);
    const limits = (notes.run.mock.calls[0] as unknown[])[3] as { notesStageSeconds: number };
    expect(limits.notesStageSeconds).toBe(DEFAULT_DEEP_PLANNER_LIMITS.notesStageSeconds);
    expect(gaps.round).toHaveBeenCalledTimes(1);
  });

  it('cuts the notes budget to the time left plus the grace', async () => {
    const { manager, context, notes } = build(LIMIT_MS - 30_000, DeepJobStopReason.TIME_CAP);
    await manager.run(context);
    const limits = (notes.run.mock.calls[0] as unknown[])[3] as { notesStageSeconds: number };
    expect(limits.notesStageSeconds).toBe(30 + DEFAULT_DEEP_PLANNER_LIMITS.notesTimeGraceSeconds);
  });
});
