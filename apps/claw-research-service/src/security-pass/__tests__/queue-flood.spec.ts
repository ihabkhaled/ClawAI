import { describe, expect, it } from 'vitest';

import { loadRefusalOf } from '../../modules/deep-research/utilities/deep-job-admission.utility';

/**
 * Security pass (rule 69), threat 5: one kind of account must not be able to fill the shared queue so that
 * another kind cannot start. What bounds one user is the per-user active cap and the daily start cap; the queue
 * is first come, first served for every plan.
 */
const settings = {
  enabled: true,
  maxConcurrentJobs: 1,
  maxQueuedJobs: 10,
  maxActiveJobsPerUser: 1,
  platformJobsPerDay: 1_000,
  platformMonthlyBudgetMicroUsd: null,
  maxQueriesPerJob: 20,
  maxPagesPerJob: 30,
  maxMinutesPerJob: 30,
  searchIntervalMs: 0,
  updatedBy: null,
  updatedAt: null,
};
const usage = (queued: number, queuedFree: number): never =>
  ({
    userActive: 0,
    userStartsToday: 0,
    queued,
    queuedFree,
    jobsToday: queued,
    platformCommittedMicroUsd: 0,
    userMonthSpentMicroUsd: 0,
  }) as never;
const inputFor = (
  planSlug: string | null,
  queued: number,
  isAdmin = false,
  queuedFree = 0,
): never =>
  ({
    maxQueuedFreeJobs: 7,
    settings,
    facts: { readable: true, isAdmin, planSlug, researchAllowed: true },
    usage: usage(queued, queuedFree),
    startsPerUserPerDay: 5,
    reserveMicroUsd: 0,
    userBudgetMicroUsd: null,
  }) as never;

describe('the shared queue (threat 5)', () => {
  it('every plan may use every place, and the queue still has one cap', () => {
    for (const plan of ['free', 'pro']) {
      expect(loadRefusalOf(inputFor(plan, 9))).toBeNull();
      expect(loadRefusalOf(inputFor(plan, 10))).toBe('QUEUE_FULL');
    }
    expect(loadRefusalOf(inputFor('free', 10, true))).toBe('QUEUE_FULL');
  });

  it('Free and no-plan jobs cannot fill the queue: paying plans and admins still get in', () => {
    for (const plan of ['free', null]) {
      expect(loadRefusalOf(inputFor(plan, 6, false, 6))).toBeNull();
      expect(loadRefusalOf(inputFor(plan, 7, false, 7))).toBe('QUEUE_FULL');
    }
    expect(loadRefusalOf(inputFor('pro', 7, false, 7))).toBeNull();
    expect(loadRefusalOf(inputFor('free', 7, true, 7))).toBeNull();
  });

  it('keeps the Free cap below the queue cap whatever the setting says', () => {
    const input = inputFor('free', 9, false, 9) as unknown as { maxQueuedFreeJobs: number };
    input.maxQueuedFreeJobs = 100;
    expect(loadRefusalOf(input as never)).toBe('QUEUE_FULL');
  });

  it('a user with one job waiting cannot add a second (the per-user cap works)', () => {
    const input = inputFor('free', 3) as unknown as { usage: { userActive: number } };
    input.usage.userActive = 1;
    expect(loadRefusalOf(input as never)).not.toBeNull();
  });
});
