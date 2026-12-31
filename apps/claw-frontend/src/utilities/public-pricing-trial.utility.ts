import type { PublicPlan } from '@/types/public-pricing.types';

/** Null when the catalog is unreadable or sells no trial: a page never guesses a length. */
export function selectTrialDays(plans: readonly PublicPlan[] | null): number | null {
  const trial = plans?.find((plan) => plan.isTrial && plan.trialDurationDays !== null);
  return trial?.trialDurationDays ?? null;
}
