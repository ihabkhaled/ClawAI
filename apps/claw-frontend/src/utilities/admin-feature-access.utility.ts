import {
  FeatureAccessState,
  PRODUCT_FEATURE_PERMISSION,
  type ProductFeature,
} from '@claw/shared-types';

import { ROUTES } from '@/constants/routes.constants';
import { UserRole } from '@/enums';
import type { AdminPlanAccessRow, AdminRoleAccessRow } from '@/types/admin-feature-access.types';
import type { PlanView } from '@/types/plan.types';
import type { RoleWithPermissions } from '@/types/role.types';

export function planFeatureState(plan: PlanView, feature: ProductFeature): FeatureAccessState {
  // A plan always carries the map from this release; a missing one reads as the server reads it.
  const found = Object.entries(plan.featureAccess ?? {}).find(([key]) => key === feature)?.[1];
  return found ?? FeatureAccessState.HIDDEN;
}

export function adminPlanAccessRows(input: {
  plans: readonly PlanView[];
  feature: ProductFeature;
  chosen: Readonly<Record<string, FeatureAccessState>>;
  savingPlanId: string | null;
  meteredSlugs: readonly string[];
}): AdminPlanAccessRow[] {
  return input.plans
    .filter((plan) => plan.isActive)
    .toSorted((left, right) => left.displayOrder - right.displayOrder)
    .map((plan) => {
      const saved = planFeatureState(plan, input.feature);
      const value = input.chosen[plan.id] ?? saved;
      return {
        planId: plan.id,
        slug: plan.slug,
        name: plan.name,
        saved,
        value,
        isDirty: value !== saved,
        isSaving: input.savingPlanId === plan.id,
        hasMeters: input.meteredSlugs.includes(plan.slug),
      };
    });
}

export function adminRoleAccessRows(
  roles: readonly RoleWithPermissions[],
  feature: ProductFeature,
): AdminRoleAccessRow[] {
  const needed = String(PRODUCT_FEATURE_PERMISSION[feature]);
  return roles.map((role) => {
    const isAdministrator = role.isSystem && role.slug === String(UserRole.ADMIN);
    return {
      roleId: role.id,
      name: role.name,
      isSystem: role.isSystem,
      isAdministrator,
      isAllowed: isAdministrator || role.permissions.includes(needed),
      href: ROUTES.ADMIN_ROLE_DETAIL(role.id),
    };
  });
}
