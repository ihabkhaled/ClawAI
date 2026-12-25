import { type PlanPriceVersion } from '../../../generated/prisma';
import { type PlanCreditTerms, type PlanWithAccess } from '../types/plans.types';

/**
 * What one user's plan grants each month. The user's own price version decides; without one (no price yet, or an
 * assignment written before versions were pinned) the monthly version on sale does. A version without frozen
 * fields falls back to the live price and rate.
 */
export function planCreditTerms(
  plan: PlanWithAccess,
  onSale: PlanPriceVersion | null,
): PlanCreditTerms {
  const pinned = plan.pinnedPrice?.planId === plan.id ? plan.pinnedPrice : null;
  const version = pinned ?? onSale;
  return {
    pinnedPriceVersionId: pinned?.id ?? null,
    priceVersion: version?.version ?? null,
    monthlyBaseMinor: version?.monthlyBaseMinor ?? onSale?.amountMinor ?? 0,
    creditPercentBps: version?.creditPercentBps ?? plan.paygCreditPercentBps,
  };
}
