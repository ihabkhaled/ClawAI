import { ProductFeature } from '@claw/shared-types';

import {
  PRODUCT_FEATURE_NAME_KEYS,
  QUOTA_LIFETIME_WINDOW,
} from '@/constants/feature-access.constants';
import { ROUTES } from '@/constants/routes.constants';
import { PlanFeature } from '@/enums/billing.enum';
import type { BillingUsage } from '@/types/billing.types';
import type { FeatureUsageInput, FeatureUsageLine } from '@/types/feature-usage.types';
import { liveSecondsToWholeMinutes } from '@/utilities/live-request.utility';

function line(
  feature: ProductFeature,
  valueKey: string,
  valueParams?: Record<string, string | number>,
): FeatureUsageLine {
  return { feature, nameKey: PRODUCT_FEATURE_NAME_KEYS[feature], valueKey, valueParams };
}

function lockedLine(feature: ProductFeature): FeatureUsageLine {
  return { ...line(feature, 'featureAccess.usage.locked'), href: ROUTES.PLAN };
}

function liveLine(input: FeatureUsageInput): FeatureUsageLine | null {
  if (input.liveUsage.isError) {
    return line(ProductFeature.LIVE_VIDEOS, 'featureAccess.usage.unavailable');
  }
  const usage = input.liveUsage.usage;
  return usage === null
    ? null
    : line(ProductFeature.LIVE_VIDEOS, 'featureAccess.usage.liveMinutes', {
        used: liveSecondsToWholeMinutes(usage.freeSecondsUsed),
        total: liveSecondsToWholeMinutes(usage.freeSecondsTotal),
      });
}

function highlightLine(input: FeatureUsageInput): FeatureUsageLine | null {
  const limits = input.highlightLimits;
  if (limits === null) {
    return null;
  }
  return limits.jobsPerMonth === null
    ? line(ProductFeature.HIGHLIGHTS, 'featureAccess.usage.jobsUnlimited', {
        used: limits.jobsUsedThisMonth,
      })
    : line(ProductFeature.HIGHLIGHTS, 'featureAccess.usage.jobsOfLimit', {
        used: limits.jobsUsedThisMonth,
        limit: limits.jobsPerMonth,
      });
}

function threadLine(usage: BillingUsage | null): FeatureUsageLine | null {
  const meter = usage?.features.find((entry) => entry.feature === PlanFeature.THREAD_GENERATION);
  if (meter === undefined) {
    return null;
  }
  if (meter.limit === null) {
    return line(ProductFeature.THREAD_GENERATION, 'featureAccess.usage.threadsUnlimited', {
      used: meter.used,
    });
  }
  const key =
    meter.window === QUOTA_LIFETIME_WINDOW
      ? 'featureAccess.usage.threadsOfTotal'
      : 'featureAccess.usage.threadsOfLimit';
  return line(ProductFeature.THREAD_GENERATION, key, { used: meter.used, limit: meter.limit });
}

/**
 * One usage line per product feature the account sees: what is left of its meter, or the upgrade
 * offer when the plan locks it. A hidden feature gets no line.
 */
export function featureUsageLines(input: FeatureUsageInput): FeatureUsageLine[] {
  const meters = [
    { access: input.live, read: (): FeatureUsageLine | null => liveLine(input) },
    { access: input.highlights, read: (): FeatureUsageLine | null => highlightLine(input) },
    { access: input.threads, read: (): FeatureUsageLine | null => threadLine(input.billingUsage) },
  ];
  return meters.flatMap(({ access, read }) => {
    if (access.isLocked) {
      return [lockedLine(access.feature)];
    }
    const found = access.canCreate ? read() : null;
    return found === null ? [] : [found];
  });
}
