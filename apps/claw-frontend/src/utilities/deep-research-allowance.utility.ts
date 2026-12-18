import type { DeepResearchJobsAllowance } from '@/types/deep-research-jobs.types';
import type { DeepResearchEligibility } from '@/types/deep-research.types';
import { budgetTermsOf } from '@/utilities/deep-research-budget.utility';
import { formatEstimatedUsd } from '@/utilities/research-governance.utility';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const numberOr = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const numberOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/**
 * The monthly allowance the eligibility answer carries (`allowance`). An older server sends none:
 * the form then falls back to the monthly count it always had, and asks for no payment.
 */
export function allowanceOf(
  eligibility: DeepResearchEligibility | null,
): DeepResearchJobsAllowance | null {
  const raw: unknown = eligibility === null ? null : Reflect.get(eligibility, 'allowance');
  if (!isRecord(raw)) {
    return null;
  }
  return {
    limit: numberOrNull(raw['limit']),
    used: numberOr(raw['used'], 0),
    remaining: numberOrNull(raw['remaining']),
    priceMicroUsd: numberOr(raw['priceMicroUsd'], 0),
    creditAvailableMicroUsd: numberOr(raw['creditAvailableMicroUsd'], 0),
    exempt: raw['exempt'] === true,
    budget: budgetTermsOf(raw['budget']),
    maxCostMicroUsdPerJob: numberOrNull(raw['maxCostMicroUsdPerJob']),
  };
}

/** True when this job would be paid from credit: the monthly count is used up and nobody exempted it. */
export const jobNeedsPayment = (allowance: DeepResearchJobsAllowance | null): boolean =>
  allowance !== null &&
  !allowance.exempt &&
  allowance.limit !== null &&
  (allowance.remaining ?? 0) <= 0;

/** The translated line about what is left: its key and numbers. */
export function allowanceLineOf(
  allowance: DeepResearchJobsAllowance,
  locale: string,
): { key: string; params: Record<string, string | number> } {
  if (allowance.exempt) {
    return { key: 'deepResearchJobs.allowance.exempt', params: {} };
  }
  if (allowance.limit === null) {
    return { key: 'deepResearchJobs.allowance.unlimited', params: {} };
  }
  if (jobNeedsPayment(allowance) && allowance.budget !== null) {
    return {
      key: 'deepResearchJobs.allowance.noneLeftBudget',
      params: {
        min: formatEstimatedUsd(allowance.budget.minMicroUsd, locale),
        max: formatEstimatedUsd(allowance.budget.maxMicroUsd, locale),
      },
    };
  }
  if (jobNeedsPayment(allowance)) {
    return {
      key: 'deepResearchJobs.allowance.noneLeft',
      params: { price: formatEstimatedUsd(allowance.priceMicroUsd, locale) },
    };
  }
  return {
    key: 'deepResearchJobs.allowance.left',
    params: { remaining: allowance.remaining ?? 0, limit: allowance.limit },
  };
}
