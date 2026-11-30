import { ProductFeature } from '@claw/shared-types';

import { FeatureAccessStatus } from '@/enums/feature-access-status.enum';
import type { FeatureAccessView } from '@/types/feature-access.types';
import { toFeatureAccessView } from '@/utilities/feature-access.utility';

// One object per feature, as the real hook memoizes: a new one per render loops any effect on it.
const ALLOWED = new Map(
  Object.values(ProductFeature).map((feature) => [
    feature,
    toFeatureAccessView(feature, { status: FeatureAccessStatus.ALLOWED, reason: null }),
  ]),
);

/** `useFeatureAccess` for a test that is not about access: the feature is allowed. */
export function allowedFeatureAccess(feature: ProductFeature): FeatureAccessView {
  return (
    ALLOWED.get(feature) ??
    toFeatureAccessView(feature, { status: FeatureAccessStatus.ALLOWED, reason: null })
  );
}
