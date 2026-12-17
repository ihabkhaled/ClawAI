import { describe, expect, it } from 'vitest';

import { loadRefusalOf } from '../../modules/deep-research/utilities/deep-job-admission.utility';

/**
 * Security pass (rule 69), threat 5: one kind of account must not be able to fill the shared queue so that
 * another kind cannot start. Places are kept for paid plans (registry setting), so Free jobs cannot take the whole queue.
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
const usage = (queued: number): never =>
  ({
    userActive: 0,
    userStartsToday: 0,
    queued,
    jobsToday: queued,
    platformCommittedMicroUsd: 0,
    userMonthSpentMicroUsd: 0,
  }) as never;
const inputFor = (planSlug: string, queued: number, isAdmin = false): never =>
  ({
    queuePlacesReservedForPaid: 3,
    settings,
    facts: { readable: true, isAdmin, planSlug, researchAllowed: true },
    usage: usage(queued),
    startsPerUserPerDay: 5,
    reserveMicroUsd: 0,
    userBudgetMicroUsd: null,
  }) as never;

describe('the shared queue (threat 5)', () => {
  it('Free starts stop short of the places kept for paid plans', () => {
    expect(loadRefusalOf(inputFor('free', 6))).toBeNull();
    expect(loadRefusalOf(inputFor('free', 7))).toBe('QUEUE_FULL');
  });

  it('a paying plan and an admin use the kept places, and the whole queue still has a cap', () => {
    expect(loadRefusalOf(inputFor('pro', 9))).toBeNull();
    expect(loadRefusalOf(inputFor('free', 0, true))).toBeNull();
    expect(loadRefusalOf(inputFor('pro', 10))).toBe('QUEUE_FULL');
  });

  it('a user with one job waiting cannot add a second (the per-user cap works)', () => {
    const input = inputFor('free', 3) as unknown as { usage: { userActive: number } };
    input.usage.userActive = 1;
    expect(loadRefusalOf(input as never)).not.toBeNull();
  });
});
