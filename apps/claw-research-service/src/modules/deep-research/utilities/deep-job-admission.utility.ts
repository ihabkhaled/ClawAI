import {
  DEEP_JOB_ACADEMIC_CALLS,
  DEEP_JOB_BLOCKED_PLANS,
  DEEP_JOB_CALLS_PER_QUERY,
  DEEP_JOB_MINUTES_CEILING,
  DEEP_JOB_PAGES_CEILING,
  DEEP_JOB_QUERIES_CEILING,
  DEEP_JOB_STARTS_PER_USER_PER_DAY,
} from '../constants/deep-research.constants';
import { DeepJobRefusal } from '../enums/deep-job-refusal.enum';
import type { UnitCosts } from '../../governance/types/research-governance.types';
import type {
  DeepJobAdmissionInput,
  DeepJobCaps,
  DeepJobPlan,
  DeepJobRequestedCaps,
  DeepJobSettings,
  DeepJobUserFacts,
} from '../types/deep-research.types';

/** The plan row that allows this user a job; null when none does. */
export function allowingPlanOf(
  facts: DeepJobUserFacts,
  plans: readonly DeepJobPlan[],
): DeepJobPlan | null {
  const slug = facts.planSlug;
  if (slug === null || DEEP_JOB_BLOCKED_PLANS.has(slug)) {
    return null;
  }
  const plan = plans.find((candidate) => candidate.planSlug === slug);
  return plan !== undefined && plan.monthlyJobs > 0 ? plan : null;
}

/** Why this user may not use background research at all, whatever the platform's load. */
export function accessRefusalOf(
  settings: DeepJobSettings,
  facts: DeepJobUserFacts,
  plan: DeepJobPlan | null,
): DeepJobRefusal | null {
  if (!settings.enabled) {
    return DeepJobRefusal.SWITCHED_OFF;
  }
  if (!facts.readable) {
    return DeepJobRefusal.PLAN_UNREADABLE;
  }
  if (facts.isAdmin) {
    return null;
  }
  return !facts.researchAllowed || plan === null ? DeepJobRefusal.NOT_ON_PLAN : null;
}

const lowest = (first: number, ...rest: Array<number | undefined>): number =>
  Math.min(first, ...rest.filter((value): value is number => value !== undefined));

/**
 * The caps one job runs under: the lowest of the code ceiling, the platform's
 * per-job setting, the plan row (none for an admin) and what the caller asked.
 */
export function effectiveCaps(
  settings: DeepJobSettings,
  plan: DeepJobPlan | null,
  requested: DeepJobRequestedCaps,
): DeepJobCaps {
  return {
    maxQueries: lowest(
      DEEP_JOB_QUERIES_CEILING,
      settings.maxQueriesPerJob,
      plan?.maxQueries,
      requested.maxQueries,
    ),
    maxPages: lowest(
      DEEP_JOB_PAGES_CEILING,
      settings.maxPagesPerJob,
      plan?.maxPages,
      requested.maxPages,
    ),
    maxMinutes: lowest(
      DEEP_JOB_MINUTES_CEILING,
      settings.maxMinutesPerJob,
      plan?.maxMinutes,
      requested.maxMinutes,
    ),
    maxCostMicroUsd: plan?.maxCostMicroUsd ?? null,
  };
}

/** The dearest priced search provider; 0 when no search price is set. */
export const dearestSearchPrice = (prices: UnitCosts): number =>
  Math.max(0, ...Object.values(prices.search));

/** What a job could cost at most at the admin's estimated prices. */
export function worstCaseJobCost(caps: DeepJobCaps, prices: UnitCosts): number {
  return (
    caps.maxQueries * DEEP_JOB_CALLS_PER_QUERY * dearestSearchPrice(prices) +
    caps.maxPages * prices.pageFetch +
    DEEP_JOB_ACADEMIC_CALLS * prices.platformCall
  );
}

/** The money one job holds: its worst case, or its money cap when that is lower. */
export function reserveFor(caps: DeepJobCaps, prices: UnitCosts): number {
  const worst = worstCaseJobCost(caps, prices);
  return caps.maxCostMicroUsd === null ? worst : Math.min(worst, caps.maxCostMicroUsd);
}

/** A spent budget refuses even a job whose estimate is 0 (no price set). */
const exceeds = (spent: number, reserve: number, budget: number): boolean =>
  spent >= budget || spent + reserve > budget;

function moneyRefusalOf(input: DeepJobAdmissionInput): DeepJobRefusal | null {
  const { settings, facts, usage, reserveMicroUsd, userBudgetMicroUsd } = input;
  const platform = settings.platformMonthlyBudgetMicroUsd;
  if (platform !== null && exceeds(usage.platformCommittedMicroUsd, reserveMicroUsd, platform)) {
    return DeepJobRefusal.PLATFORM_BUDGET;
  }
  if (facts.isAdmin || userBudgetMicroUsd === null) {
    return null;
  }
  return exceeds(usage.userMonthSpentMicroUsd, reserveMicroUsd, userBudgetMicroUsd)
    ? DeepJobRefusal.USER_BUDGET
    : null;
}

/** The load and money bounds, decided under the admission lock. Null = the job may start. */
export function loadRefusalOf(input: DeepJobAdmissionInput): DeepJobRefusal | null {
  const { settings, facts, plan, usage } = input;
  if (usage.userActive >= settings.maxActiveJobsPerUser) {
    return DeepJobRefusal.ALREADY_RUNNING;
  }
  if (usage.userStartsToday >= DEEP_JOB_STARTS_PER_USER_PER_DAY) {
    return DeepJobRefusal.TOO_MANY_STARTS;
  }
  if (!facts.isAdmin && plan !== null && usage.userMonthJobs >= plan.monthlyJobs) {
    return DeepJobRefusal.MONTHLY_JOBS_USED;
  }
  if (usage.queued >= settings.maxQueuedJobs) {
    return DeepJobRefusal.QUEUE_FULL;
  }
  if (usage.jobsToday >= settings.platformJobsPerDay) {
    return DeepJobRefusal.PLATFORM_DAILY_LIMIT;
  }
  return moneyRefusalOf(input);
}
