import { PlanFeatureKey, PlanFeatureWindow } from '../../../generated/prisma';
import {
  type CountedFeatureCap,
  type FeatureAllowanceSnapshot,
  type FeatureCap,
  type ThreadAllowanceLimits,
} from '../types/quota.types';

/**
 * The caps a plan puts on Thread runs, the lifetime one first: when both are full, the one that
 * never renews is the one to report. `null` adds no cap.
 */
export function toThreadAllowanceCaps(
  limits: ThreadAllowanceLimits,
  monthKey: string,
): FeatureCap[] {
  const caps: FeatureCap[] = [];
  if (limits.maxThreadGenerationsLifetime !== null) {
    // Only runs a lifetime-capped plan reserved: a paid month's Threads, and an unmetered
    // administrator run (no plan), never use up the lifetime number of the plan a user returns to.
    caps.push({
      limit: limits.maxThreadGenerationsLifetime,
      window: PlanFeatureWindow.LIFETIME,
      where: { window: PlanFeatureWindow.LIFETIME, planId: { not: null } },
    });
  }
  if (limits.maxThreadGenerationsPerMonth !== null) {
    caps.push({
      limit: limits.maxThreadGenerationsPerMonth,
      window: PlanFeatureWindow.MONTH,
      where: { periodKey: monthKey },
    });
  }
  return caps;
}

function remainingOf({ cap, used }: CountedFeatureCap): number {
  return Math.max(0, cap.limit - used);
}

/** One usage row for the two caps: the one that leaves the least (the lifetime one on a tie). */
export function toThreadAllowanceRow(
  counted: readonly CountedFeatureCap[],
  monthUsedWhenUncapped: number,
): FeatureAllowanceSnapshot {
  const feature = PlanFeatureKey.THREAD_GENERATION;
  const [first, ...rest] = counted;
  if (first === undefined) {
    return {
      feature,
      allowed: true,
      limit: null,
      used: monthUsedWhenUncapped,
      remaining: null,
      window: PlanFeatureWindow.MONTH,
    };
  }
  const binding = rest.reduce(
    (tightest, next) => (remainingOf(next) < remainingOf(tightest) ? next : tightest),
    first,
  );
  return {
    feature,
    allowed: remainingOf(binding) > 0,
    limit: binding.cap.limit,
    used: binding.used,
    remaining: remainingOf(binding),
    window: binding.cap.window,
  };
}
