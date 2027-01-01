import {
  DeepResearchBudgetChoice,
  type DeepResearchOptionCap,
  type DeepResearchQuoteLine,
} from '@claw/shared-types';
import { PLAN_SLUG_FREE } from '@claw/shared-constants';
import {
  DEEP_JOB_ACADEMIC_CALLS,
  DEEP_JOB_CALLS_PER_QUERY,
  DEEP_JOB_MINUTES_CEILING,
  DEEP_JOB_PAGES_CEILING,
  DEEP_JOB_QUERIES_CEILING,
} from '../constants/deep-research.constants';
import { DEEP_TRANSACTION_UNAVAILABLE_CODES } from '../constants/deep-admission.constants';
import { DeepJobRefusal } from '../enums/deep-job-refusal.enum';
import { newestPricePolicy } from './deep-price-policy.utility';
import { mayUseWhileSwitch } from './deep-research-availability.utility';
import type { UnitCosts } from '../../governance/types/research-governance.types';
import type { DeepJobStartRequest, DeepSizeBounds } from '../types/deep-admission.types';
import type { DeepJobOptionTerms } from '../types/deep-job-option.types';
import type {
  DeepJobAdmissionInput,
  DeepJobCaps,
  DeepJobPlan,
  DeepJobRequestedCaps,
  DeepJobSettings,
  DeepJobUserFacts,
} from '../types/deep-research.types';

/** The transaction could not start, or ran out of time: nothing was saved and the caller may try again. */
export function isTransactionUnavailable(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    DEEP_TRANSACTION_UNAVAILABLE_CODES.has((error as { code?: unknown }).code)
  );
}

/**
 * The plan's optional bounds row. It no longer decides whether a user may start (auth-service does, ADR-307):
 * a plan with no row, and the Free plan, simply have no extra bounds.
 */
export function planRowOf(
  facts: DeepJobUserFacts,
  plans: readonly DeepJobPlan[],
): DeepJobPlan | null {
  const slug = facts.planSlug;
  return slug === null ? null : (plans.find((candidate) => candidate.planSlug === slug) ?? null);
}

/**
 * Why this user may not use background research at all, whatever the plan: the switch (Off, Admins only, Everyone)
 * and an unreadable plan. In "Admins only" an administrator passes and everyone else is refused as if it were off.
 */
export function accessRefusalOf(
  settings: DeepJobSettings,
  facts: DeepJobUserFacts,
): DeepJobRefusal | null {
  if (!mayUseWhileSwitch(settings, facts.isAdmin)) {
    return DeepJobRefusal.SWITCHED_OFF;
  }
  return facts.readable ? null : DeepJobRefusal.PLAN_UNREADABLE;
}

const lowest = (first: number, ...rest: Array<number | undefined>): number =>
  Math.min(first, ...rest.filter((value): value is number => value !== undefined));

/**
 * The caps one job runs under: the lowest of the code ceiling, the job size's bound (registry), the
 * platform's per-job setting, the plan row (none for an admin) and what the caller asked.
 * A number the caller did not name starts from `defaults` (registry), so a start with no choices (chat, or the
 * page left as is) is never the plan's maximum; a caller may name a higher number, which only the lower bounds
 * above still clamp. A start that bought a budget passes no defaults (the caller decides): it may run to the size and
 * plan maxima until the budget's money cap stops it (ADR-311).
 *
 * The money cap comes from the allowance decision (`allowanceCapMicroUsd`: the plan's per-job cap set in the plan
 * page, or for a bought budget the budget less the margin, ADR-311). The plan row's own `maxCostMicroUsd` is only
 * the fallback for a plan whose cap auth-service does not set, so an administrator edits the cap in one place.
 */
/** The money cap auth reports for a person, or null for an administrator, an unreadable answer or no cap. */
export function snapshotCapOf(
  snapshot: { exempt?: boolean; maxCostMicroUsdPerJob?: number | null } | null | undefined,
): number | null {
  return snapshot?.exempt === true ? null : (snapshot?.maxCostMicroUsdPerJob ?? null);
}

/** The `budgetMicroUsd` field of an admit call, present only when the person bought a budget. */
export function budgetFieldOf(
  budgetMicroUsd: number | null,
  options: DeepResearchQuoteLine[] = [],
): {
  budgetMicroUsd?: number;
  options?: DeepResearchQuoteLine[];
} {
  // Options are paid inside a budget, so without one they are never sent.
  if (budgetMicroUsd === null) return {};
  return options.length === 0 ? { budgetMicroUsd } : { budgetMicroUsd, options };
}

/** The second limit the person accepted, so auth-service checks it before it charges. An older rule has none. */
export function secondLimitFieldOf(
  request: Pick<DeepJobStartRequest, 'budgetMicroUsd' | 'budgetChoice' | 'secondLimitMicroUsd'>,
): { secondLimitMicroUsd?: number } {
  const goesOn = request.budgetChoice === DeepResearchBudgetChoice.CONTINUE_TO_SECOND_LIMIT;
  return !goesOn ||
    request.budgetMicroUsd === null ||
    request.secondLimitMicroUsd === undefined ||
    newestPricePolicy().pricePolicyVersion === undefined
    ? {}
    : { secondLimitMicroUsd: request.secondLimitMicroUsd };
}

/**
 * The option caps the admission answered with, each with the units the person was shown (auth-service refuses a start
 * whose units are not the offered ones); an answer without caps adds no field.
 */
export function optionCapsFieldOf(
  optionCaps: DeepResearchOptionCap[] | undefined,
  chosen: readonly DeepResearchQuoteLine[] = [],
): { optionCaps?: DeepJobOptionTerms[] } {
  return optionCaps === undefined
    ? {}
    : {
        optionCaps: optionCaps.map((cap) => {
          const plannedUnits = chosen.find((option) => option.key === cap.key)?.plannedUnits;
          return plannedUnits === undefined ? cap : { ...cap, plannedUnits };
        }),
      };
}

export function effectiveCaps(
  settings: DeepJobSettings,
  size: DeepSizeBounds,
  plan: DeepJobPlan | null,
  requested: DeepJobRequestedCaps,
  allowanceCapMicroUsd: number | null = null,
  defaults: DeepJobRequestedCaps = {},
): DeepJobCaps {
  return {
    maxQueries: lowest(
      DEEP_JOB_QUERIES_CEILING,
      size.maxQueries,
      settings.maxQueriesPerJob,
      plan?.maxQueries,
      requested.maxQueries ?? defaults.maxQueries,
    ),
    maxPages: lowest(
      DEEP_JOB_PAGES_CEILING,
      size.maxPages,
      settings.maxPagesPerJob,
      plan?.maxPages,
      requested.maxPages ?? defaults.maxPages,
    ),
    maxMinutes: lowest(
      DEEP_JOB_MINUTES_CEILING,
      size.maxMinutes,
      settings.maxMinutesPerJob,
      plan?.maxMinutes,
      requested.maxMinutes ?? defaults.maxMinutes,
    ),
    maxCostMicroUsd: allowanceCapMicroUsd ?? plan?.maxCostMicroUsd ?? null,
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

/** Free and no-plan accounts stop one place short of the queue cap at least, so they cannot lock out payers. */
function freeQueueFull(input: DeepJobAdmissionInput): boolean {
  const { settings, facts, usage } = input;
  const named = facts.planSlug !== null && facts.planSlug !== PLAN_SLUG_FREE;
  if (facts.isAdmin || (named && facts.openTier !== true)) {
    return false;
  }
  const open = Math.min(input.maxQueuedFreeJobs, settings.maxQueuedJobs - 1);
  return usage.queuedFree >= Math.max(1, open);
}

/** The load and money bounds, decided under the admission lock. Null = the job may start. */
export function loadRefusalOf(input: DeepJobAdmissionInput): DeepJobRefusal | null {
  const { settings, usage } = input;
  if (usage.userActive >= settings.maxActiveJobsPerUser) {
    return DeepJobRefusal.ALREADY_RUNNING;
  }
  if (usage.userStartsToday >= input.startsPerUserPerDay) {
    return DeepJobRefusal.TOO_MANY_STARTS;
  }
  // One queue, first come, first served; only how much of it Free accounts may hold is capped.
  if (usage.queued >= settings.maxQueuedJobs || freeQueueFull(input)) {
    return DeepJobRefusal.QUEUE_FULL;
  }
  if (usage.jobsToday >= settings.platformJobsPerDay) {
    return DeepJobRefusal.PLATFORM_DAILY_LIMIT;
  }
  return moneyRefusalOf(input);
}

/** The days the report is kept, as auth-service froze them; no field when it froze none. */
export function retentionFieldOf(days: number | null | undefined): {
  reportRetentionDays?: number;
} {
  return typeof days === 'number' ? { reportRetentionDays: days } : {};
}
