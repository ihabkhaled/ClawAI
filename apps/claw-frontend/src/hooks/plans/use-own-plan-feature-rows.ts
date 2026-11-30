import { ProductFeature } from '@claw/shared-types';
import { useMemo } from 'react';

import { OWN_CARD_OMITTED_REASONS } from '@/constants/feature-access.constants';
import { useFeatureAccess } from '@/hooks/feature-access/use-feature-access';
import type { PlanFeatureRow } from '@/types/feature-access.types';
import type { UserEntitlements } from '@/types/plan.types';
import { planFeatureRows } from '@/utilities/plan-feature-rows.utility';

/**
 * The product-feature lines of the signed-in user's own plan card: what the plan says, without a
 * feature their role or a platform switch hides.
 */
export function useOwnPlanFeatureRows(entitlements: UserEntitlements | null): PlanFeatureRow[] {
  const live = useFeatureAccess(ProductFeature.LIVE_VIDEOS);
  const highlights = useFeatureAccess(ProductFeature.HIGHLIGHTS);
  const threads = useFeatureAccess(ProductFeature.THREAD_GENERATION);

  return useMemo(() => {
    const omitted = new Set(
      [live, highlights, threads]
        .filter((access) => access.reason !== null && OWN_CARD_OMITTED_REASONS.has(access.reason))
        .map((access) => access.feature),
    );
    return planFeatureRows({
      featureAccess: entitlements?.featureAccess,
      maxThreadGenerationsPerMonth: entitlements?.plan?.limits?.maxThreadGenerationsPerMonth,
      maxThreadGenerationsLifetime: entitlements?.plan?.limits?.maxThreadGenerationsLifetime,
      omitted,
    });
  }, [entitlements, live, highlights, threads]);
}
