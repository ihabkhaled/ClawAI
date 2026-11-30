import type { ProductFeature } from '@claw/shared-types';
import { useMemo } from 'react';

import { useFeaturePlatform } from '@/hooks/feature-access/use-feature-platform';
import { useEntitlements } from '@/hooks/plans/use-entitlements';
import { useAuthStore } from '@/stores/auth.store';
import type { FeatureAccessView } from '@/types/feature-access.types';
import {
  resolveFeatureAccessStatus,
  toFeatureAccessView,
} from '@/utilities/feature-access.utility';
import { isAdmin as isAdminUser } from '@/utilities/permissions.utility';

/**
 * The one access hook of a product feature: the role permission, the plan's state from
 * `/auth/me/entitlements` and the platform switch. It only shapes the interface; every service
 * decides again on the request.
 */
export function useFeatureAccess(feature: ProductFeature): FeatureAccessView {
  const user = useAuthStore((state) => state.user);
  const { entitlements, isLoading, isError } = useEntitlements();
  const platform = useFeaturePlatform(feature, user !== null);

  return useMemo(
    () =>
      toFeatureAccessView(
        feature,
        resolveFeatureAccessStatus({
          feature,
          isAdmin: isAdminUser(user),
          permissions: entitlements?.permissions ?? user?.permissions ?? [],
          planAccess: entitlements?.featureAccess,
          isEntitlementsLoading: isLoading,
          isEntitlementsError: isError,
          platform,
        }),
      ),
    [feature, user, entitlements, isLoading, isError, platform],
  );
}
