'use client';

import { useMemo } from 'react';

import { useCurrentUser } from '@/hooks/auth/use-current-user';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { usePlanFeatures } from '@/hooks/auth/use-plan-features';
import { useAppPathname } from '@/hooks/common/use-app-pathname';
import { useEntitlements } from '@/hooks/plans/use-entitlements';
import type { UseRoutePermissionGuardReturn } from '@/types';
import { requiredRequirementForPath } from '@/utilities';

// Controller hook for route-level UI gating. Resolves the requirement (a
// Permission, a PlanFeature, both, or neither) for the current pathname and
// checks each declared dimension against the signed-in user. When the route
// has no requirement (null) it is open. While entitlements, or a profile that
// does not carry its permissions yet, are still loading, callers render a
// spinner. Backend still enforces access; this only gates the UI.
//
// The path is read WITHOUT its language: in the browser every portal address is
// `/<language>/...`, which matches no ROUTE_PERMISSIONS prefix as it stands.
export function useRoutePermissionGuard(): UseRoutePermissionGuardReturn {
  const pathname = useAppPathname();
  const { can, isAdmin } = usePermissions();
  const { has, isLoading: isPlanLoading } = usePlanFeatures();
  // `has` answers false for a plan that could not be read, which is not a plan that lacks it.
  const isPlanKnown = useEntitlements().entitlements !== null;
  const { user, isLoading: isProfileLoading } = useCurrentUser();
  const arePermissionsPending = !isAdmin && user?.permissions === undefined && isProfileLoading;

  return useMemo(() => {
    const required = requiredRequirementForPath(pathname);
    if (required === null) {
      return {
        allowed: true,
        requiredPermission: null,
        requiredFeature: null,
        lockedPlanFeature: null,
        isLoading: isPlanLoading,
      };
    }
    const permissionAllowed = required.permission === undefined ? true : can(required.permission);
    const featureAllowed = required.feature === undefined ? true : has(required.feature);
    const isPlanTheOnlyReason = permissionAllowed && !featureAllowed && isPlanKnown;
    return {
      allowed: permissionAllowed && featureAllowed,
      requiredPermission: required.permission ?? null,
      requiredFeature: required.feature ?? null,
      lockedPlanFeature: isPlanTheOnlyReason ? (required.feature ?? null) : null,
      isLoading: isPlanLoading || (required.permission !== undefined && arePermissionsPending),
    };
  }, [pathname, can, has, isPlanKnown, isPlanLoading, arePermissionsPending]);
}
