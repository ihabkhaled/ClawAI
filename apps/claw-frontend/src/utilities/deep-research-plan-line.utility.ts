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

/**
 * "Up to $X of research per job": drawn only from a cap the catalogue serves (a whole number of
 * micro-USD above zero), so an older service or a plan without one says nothing.
 */
export function deepResearchPerJobCapLine(
  capMicroUsd: number | null | undefined,
  formatPrice: (microUsd: number) => string,
): DeepResearchPlanLine | null {
  if (typeof capMicroUsd !== 'number' || !Number.isInteger(capMicroUsd) || capMicroUsd <= 0) {
    return null;
  }
  return { key: 'deepResearchPlan.line.perJobCap', params: { amount: formatPrice(capMicroUsd) } };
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
