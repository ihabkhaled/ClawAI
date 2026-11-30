import { FeatureAccessState, ProductFeature } from '@claw/shared-types';

import { PRODUCT_FEATURE_NAME_KEYS, PRODUCT_FEATURES } from '@/constants/feature-access.constants';
import type { PlanFeatureRow, PlanFeatureRowsInput } from '@/types/feature-access.types';

function threadValue(
  month: number | null | undefined,
  lifetime: number | null | undefined,
): Pick<PlanFeatureRow, 'valueKey' | 'valueParams' | 'isIncluded'> {
  if (month === undefined && lifetime === undefined) {
    return { valueKey: 'featureAccess.plan.included', isIncluded: true };
  }
  if (month === 0 || lifetime === 0) {
    return { valueKey: 'featureAccess.plan.threadsNone', isIncluded: false };
  }
  const monthly = month ?? null;
  const total = lifetime ?? null;
  if (monthly !== null && total !== null) {
    return {
      valueKey: 'featureAccess.plan.threadsPerMonthAndTotal',
      valueParams: { count: monthly, total },
      isIncluded: true,
    };
  }
  if (monthly !== null) {
    return {
      valueKey: 'featureAccess.plan.threadsPerMonth',
      valueParams: { count: monthly },
      isIncluded: true,
    };
  }
  return total === null
    ? { valueKey: 'featureAccess.plan.threadsUnlimited', isIncluded: true }
    : {
        valueKey: 'featureAccess.plan.threadsTotal',
        valueParams: { total },
        isIncluded: true,
      };
}

/**
 * The product-feature lines of a plan card (ADR-242). A HIDDEN feature is not mentioned at all, a
 * LOCKED one reads "not included", and Thread creation names its monthly allowance. A catalog from
 * an older service carries no states, so no line is drawn.
 */
export function planFeatureRows(input: PlanFeatureRowsInput): PlanFeatureRow[] {
  const access = input.featureAccess;
  if (access === undefined) {
    return [];
  }
  return PRODUCT_FEATURES.flatMap((feature): PlanFeatureRow[] => {
    const state = Object.entries(access).find(([key]) => key === feature)?.[1];
    if (state === undefined || state === FeatureAccessState.HIDDEN) {
      return [];
    }
    if (input.omitted?.has(feature) === true) {
      return [];
    }
    if (state === FeatureAccessState.LOCKED) {
      return [
        {
          feature,
          nameKey: PRODUCT_FEATURE_NAME_KEYS[feature],
          valueKey: 'featureAccess.plan.notIncluded',
          isIncluded: false,
        },
      ];
    }
    if (feature === ProductFeature.THREAD_GENERATION) {
      const value = threadValue(
        input.maxThreadGenerationsPerMonth,
        input.maxThreadGenerationsLifetime,
      );
      return [{ feature, nameKey: PRODUCT_FEATURE_NAME_KEYS[feature], ...value }];
    }
    return [
      {
        feature,
        nameKey: PRODUCT_FEATURE_NAME_KEYS[feature],
        valueKey: 'featureAccess.plan.included',
        isIncluded: true,
      },
    ];
  });
}
