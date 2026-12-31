import { DeepResearchJobSize } from '@claw/shared-types';

import type { DeepResearchPlanLine, DeepResearchPlanLineInput } from '@/types/feature-access.types';

/**
 * The one Deep research line of a plan card, drawn from the live catalogue and never from a literal
 * number. Nothing is drawn when the catalogue carries no count (an older service, or Deep research
 * not launched yet), when the plan includes none (0), or when the count is not a whole number.
 * The price part appears only when the catalogue serves a price above zero.
 */
export function deepResearchPlanLine(
  input: DeepResearchPlanLineInput,
): DeepResearchPlanLine | null {
  // Paid from credit: the monthly count and its price are no longer how anyone buys a job.
  if (input.payAsYouGo !== undefined && input.payAsYouGo !== null) {
    return input.payAsYouGo ? payAsYouGoLine(input.retentionDays) : null;
  }
  const count = input.jobsPerMonth;
  if (count === undefined) {
    return null;
  }
  if (count === null) {
    return { key: 'deepResearchPlan.line.unlimited' };
  }
  if (!Number.isInteger(count) || count <= 0) {
    return null;
  }
  const price = input.overagePriceMicroUsd;
  if (typeof price === 'number' && Number.isInteger(price) && price > 0) {
    return {
      key: 'deepResearchPlan.line.limitedWithPrice',
      params: { count, price: input.formatPrice(price) },
    };
  }
  return { key: 'deepResearchPlan.line.limited', params: { count } };
}

function payAsYouGoLine(days: number | null | undefined): DeepResearchPlanLine {
  if (days === 0) {
    return { key: 'deepResearchPlan.line.creditKeptForever' };
  }
  return typeof days === 'number' && Number.isInteger(days) && days > 0
    ? { key: 'deepResearchPlan.line.creditKept', params: { days } }
    : { key: 'deepResearchPlan.line.credit' };
}

/** A job size from a form control; anything unknown keeps the current (or the safe STANDARD). */
export function toDeepResearchJobSize(
  value: string,
  fallback: DeepResearchJobSize,
): DeepResearchJobSize {
  return value === DeepResearchJobSize.LARGE || value === DeepResearchJobSize.STANDARD
    ? value
    : fallback;
}
