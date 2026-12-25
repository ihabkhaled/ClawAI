import { type PlanWithAccess } from '../../plans/types/plans.types';
import { creditFromPayment } from './credit-conversion.utility';

/**
 * The plan's monthly money limit in micro-USD; `null` = no money limit. The one place that reads it.
 * The user's price version decides when it carries a share of a real monthly price; a version without one, and a
 * plan with no price, use the plan's fixed column.
 */
export function planMoneyLimitMicroUsd(
  plan: Pick<PlanWithAccess, 'id' | 'monthlyProviderCostCeilingMicroUsd' | 'pinnedPrice'> | null,
): bigint | null {
  const pin = plan?.pinnedPrice;
  const percentBps = pin?.planId === plan?.id ? (pin?.costLimitPercentBps ?? null) : null;
  const base = pin?.monthlyBaseMinor ?? 0;
  return percentBps !== null && base > 0
    ? creditFromPayment(base, percentBps)
    : (plan?.monthlyProviderCostCeilingMicroUsd ?? null);
}
