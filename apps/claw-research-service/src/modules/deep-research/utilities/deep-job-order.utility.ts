import { PLAN_SLUG_FREE } from '@claw/shared-constants';

import type { Prisma } from '../../../generated/prisma';
import { DEEP_MS_PER_SECOND, DEEP_SECONDS_PER_MINUTE } from '../constants/deep-admission.constants';

/** What the order of the queue reads: the plan facts stored with the job at admission, nothing asked of auth. */
export type OrderedJob = { id: string; planSlug: string | null; createdAt: Date };

/** A paid plan is any named plan other than Free; a job with no plan fact waits like a Free one. */
export const isPaidPlanSlug = (planSlug: string | null): boolean =>
  planSlug !== null && planSlug !== PLAN_SLUG_FREE;

/** A Free job that has waited since this moment counts as paid, so it can never starve. */
export function freeWaitCutoff(now: Date, freeJobPriorityAfterMinutes: number): Date {
  return new Date(
    now.getTime() - freeJobPriorityAfterMinutes * DEEP_SECONDS_PER_MINUTE * DEEP_MS_PER_SECOND,
  );
}

const countsAsPaid = (job: OrderedJob, cutoff: Date): boolean =>
  isPaidPlanSlug(job.planSlug) || job.createdAt.getTime() <= cutoff.getTime();

/** The same rule as `countsAsPaid`, as a database filter (a null plan is never equal to `free`, so it is excluded: it waits like Free). */
export function paidOrWaitedWhere(cutoff: Date): Prisma.ResearchJobWhereInput {
  return { OR: [{ planSlug: { not: PLAN_SLUG_FREE } }, { createdAt: { lte: cutoff } }] };
}

/**
 * The order jobs run in: paid (or long-waiting Free) first, oldest first inside each group, then the other Free
 * jobs, oldest first. The worker's claim and the place in line both follow this one rule.
 */
export function inClaimOrder<T extends OrderedJob>(jobs: readonly T[], cutoff: Date): T[] {
  const byAge = (a: T, b: T): number => a.createdAt.getTime() - b.createdAt.getTime();
  const first = jobs.filter((job) => countsAsPaid(job, cutoff)).sort(byAge);
  const rest = jobs.filter((job) => !countsAsPaid(job, cutoff)).sort(byAge);
  return [...first, ...rest];
}
