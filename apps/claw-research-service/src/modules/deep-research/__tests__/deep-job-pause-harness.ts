import { type Mock, vi } from 'vitest';
import { DeepResearchPauseReason } from '@claw/shared-types';

import { type ResearchJob, ResearchJobBilling, ResearchJobStatus } from '../../../generated/prisma';
import { DeepJobApprovalResult } from '../enums/deep-job-approval-result.enum';
import { DeepJobPauseManager } from '../managers/deep-job-pause.manager';
import type { ResearchJobPauseRepository } from '../repositories/research-job-pause.repository';
import type { DeepJobPauseRef } from '../types/deep-job-pause.types';
import { addedCostOf } from '../utilities/deep-job-pause.utility';
import { type DeepHarness, type FakeJobStore, makeHarness, makeJob } from './deep-research-harness';

const HOUR = 3_600_000;

type PausePort = Pick<
  ResearchJobPauseRepository,
  | 'stopAtLimit'
  | 'approve'
  | 'resume'
  | 'refuse'
  | 'take'
  | 'listToEnd'
  | 'listExtending'
  | 'noteAsked'
  | 'requestOwnerPause'
  | 'stopForOwner'
  | 'resumeOwner'
>;

/** The pause repository's rules in memory, on the test's clock. The real SQL has its own spec on PostgreSQL. */
export function pauseStoreOn(
  store: FakeJobStore,
  committed: { microUsd: number } = { microUsd: 0 },
): PausePort {
  const all = (): ResearchJob[] => [...store.jobs.values()];
  const write = (id: string, patch: Partial<ResearchJob>): boolean => {
    const job = store.job(id);
    store.jobs.set(id, { ...job, ...patch, pauseRevision: job.pauseRevision + 1 });
    return true;
  };
  const at = (ref: DeepJobPauseRef, from: ResearchJobStatus[]): ResearchJob | null => {
    const job = store.job(ref.jobId);
    return from.includes(job.status) &&
      job.pauseId === ref.pauseId &&
      job.pauseRevision === ref.revision
      ? job
      : null;
  };
  const resumed = (job: ResearchJob): Partial<ResearchJob> => ({
    expiresAt: new Date(job.expiresAt.getTime() + Date.now() - (job.pausedAt?.getTime() ?? 0)),
    pausedAt: null,
    decisionDeadlineAt: null,
    pauseReason: null,
  });
  const overdue = (job: ResearchJob): boolean =>
    job.decisionDeadlineAt !== null && job.decisionDeadlineAt.getTime() <= Date.now();
  const fits = (job: ResearchJob, addMicroUsd: number, limit: number | null): boolean =>
    limit === null || committed.microUsd + addedCostOf(job, addMicroUsd) <= limit;
  const { PAUSED_BUDGET, PAUSED_OWNER, EXTENDING, RUNNING, QUEUED } = ResearchJobStatus;
  return {
    requestOwnerPause: async (id, userId, maxPauses) => {
      const job = store.job(id);
      if (
        job.userId !== userId ||
        (job.status !== QUEUED && job.status !== RUNNING) ||
        job.cancelRequested ||
        job.finishReason !== null ||
        job.ownerPauses >= maxPauses
      ) {
        return false;
      }
      store.jobs.set(id, { ...job, ownerPauseRequested: true });
      return true;
    },
    stopForOwner: async (asked) => {
      const job = store.job(asked.jobId);
      if (
        job.leaseToken !== asked.leaseToken ||
        job.status !== RUNNING ||
        !job.ownerPauseRequested ||
        job.cancelRequested ||
        job.finishReason !== null
      ) {
        return false;
      }
      return write(job.id, {
        status: PAUSED_OWNER,
        pauseId: asked.pauseId,
        pauseReason: DeepResearchPauseReason.OWNER,
        pausedAt: new Date(),
        decisionDeadlineAt: new Date(Date.now() + asked.maxHours * HOUR),
        ownerPauseRequested: false,
        ownerPauses: job.ownerPauses + 1,
        leaseToken: null,
        leaseUntil: null,
        nextRunAt: new Date(),
      });
    },
    resumeOwner: async (ref, redirect = null) => {
      const job = at(ref, [PAUSED_OWNER]);
      return job === null || overdue(job) || job.cancelRequested
        ? false
        : write(job.id, {
            status: QUEUED,
            nextRunAt: new Date(),
            ...resumed(job),
            ...(redirect === null
              ? {}
              : {
                  focus: redirect.focus,
                  researchPlan: null,
                  planState: redirect.planState as never,
                }),
          });
    },
    stopAtLimit: async (asked, { limitMicroUsd }) => {
      const job = store.job(asked.jobId);
      const hasRoom = fits(job, asked.topUp?.addMicroUsd ?? 0, limitMicroUsd);
      const input = hasRoom ? asked : { ...asked, topUp: null };
      if (
        job.leaseToken !== input.leaseToken ||
        job.status !== RUNNING ||
        job.cancelRequested ||
        job.finishReason !== null
      ) {
        return false;
      }
      return write(job.id, {
        status: input.topUp === null ? PAUSED_BUDGET : EXTENDING,
        pauseId: input.pauseId,
        pauseReason: DeepResearchPauseReason.BUDGET_REACHED,
        pausedAt: new Date(),
        decisionDeadlineAt: new Date(Date.now() + input.decisionHours * HOUR),
        topUpKey: input.topUp?.key ?? null,
        topUpMicroUsd: input.topUp === null ? null : BigInt(input.topUp.addMicroUsd),
        ...(input.topUp === null ? {} : { budgetChoice: 'ASK' }),
        ownerPauseRequested: false,
        leaseToken: null,
        leaseUntil: null,
        nextRunAt: new Date(),
      });
    },
    approve: async (ref, topUp, { limitMicroUsd }) => {
      if (!fits(store.job(ref.jobId), topUp.addMicroUsd, limitMicroUsd)) {
        return DeepJobApprovalResult.NO_ROOM;
      }
      const job = at(ref, [PAUSED_BUDGET]);
      if (job === null || overdue(job) || job.cancelRequested) return DeepJobApprovalResult.DECIDED;
      write(job.id, {
        status: EXTENDING,
        topUpKey: topUp.key,
        topUpMicroUsd: BigInt(topUp.addMicroUsd),
      });
      return DeepJobApprovalResult.ACCEPTED;
    },
    resume: async (ref, budget) => {
      const job = at(ref, [EXTENDING]);
      return job === null
        ? false
        : write(job.id, {
            status: QUEUED,
            priceMicroUsd: BigInt(budget.totalMicroUsd),
            maxCostMicroUsd: BigInt(budget.maxCostMicroUsd),
            nextRunAt: new Date(),
            ...resumed(job),
          });
    },
    refuse: async (ref, pauseId) => {
      const job = at(ref, [EXTENDING]);
      return job === null
        ? false
        : write(job.id, { status: PAUSED_BUDGET, pauseId, topUpKey: null, topUpMicroUsd: null });
    },
    take: async (ref, take) => {
      const cancels = take.finishReason === null;
      const job = at(
        ref,
        cancels || take.overdueOnly
          ? [PAUSED_BUDGET, PAUSED_OWNER, EXTENDING]
          : [PAUSED_BUDGET, PAUSED_OWNER],
      );
      return job === null ||
        (!cancels && job.cancelRequested) ||
        (take.overdueOnly && !overdue(job))
        ? false
        : write(job.id, {
            status: RUNNING,
            leaseToken: take.leaseToken,
            leaseUntil: take.leaseUntil,
            cancelRequested: job.cancelRequested || cancels,
            finishReason: take.finishReason,
            ...resumed(job),
          });
    },
    listToEnd: async () =>
      all().filter(
        (job) =>
          ((job.status === PAUSED_BUDGET || job.status === PAUSED_OWNER) &&
            (overdue(job) || job.cancelRequested)) ||
          (job.status === EXTENDING && job.cancelRequested),
      ),
    listExtending: async () => all().filter((job) => job.status === EXTENDING),
    noteAsked: async () => {},
  };
}

export type PauseHarness = DeepHarness & {
  pauses: DeepJobPauseManager;
  extend: Mock;
  /** The "your job waits for you" notice. */
  notifyPaused: Mock;
  /** What the platform has already promised this month. */
  committed: { microUsd: number };
};

/** The real worker, slice, finalizer and pause manager on the in-memory store. A search costs 100 micro-USD. */
export function makePauseHarness(allowance?: { settle: Mock }): PauseHarness {
  const extend = vi.fn();
  const committed = { microUsd: 0 };
  const notifyPaused = vi.fn();
  let made: DeepJobPauseManager | undefined;
  const harness = makeHarness({
    ...(allowance === undefined ? {} : { allowance }),
    pauses: ({ store, finalizer, settings, reader, events }) => {
      made = new DeepJobPauseManager(
        store as never,
        pauseStoreOn(store, committed) as never,
        finalizer,
        { extend } as never,
        settings as never,
        events as never,
        reader as never,
        undefined,
        undefined,
        { notifyPausedInBackground: notifyPaused } as never,
      );
      return made;
    },
  });
  harness.state.prices = { ...harness.state.prices, search: { OLLAMA_WEB: 100 } };
  return { ...harness, pauses: made as DeepJobPauseManager, extend, committed, notifyPaused };
}

/** A job of the rule with an accepted limit: 1,000 of price is 500 of cost in these made-up numbers. */
export const limitJob = (over: Partial<ResearchJob> = {}): ResearchJob =>
  makeJob({
    pricePolicyVersion: 2,
    billing: ResearchJobBilling.PAID,
    requestKey: 'page:user-1:key-0001',
    priceMicroUsd: 1_000n,
    maxCostMicroUsd: 500n,
    maxQueries: 100,
    ...over,
  });
