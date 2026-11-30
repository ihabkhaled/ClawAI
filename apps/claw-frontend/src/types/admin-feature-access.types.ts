import type { FeatureAccessState, ProductFeature } from '@claw/shared-types';

import type { TranslateFunction } from '@/types/i18n.types';

export type AdminPlanAccessRow = {
  planId: string;
  slug: string;
  name: string;
  /** The saved state. */
  saved: FeatureAccessState;
  /** The state chosen in the select. */
  value: FeatureAccessState;
  isDirty: boolean;
  isSaving: boolean;
  /** True when this feature's policy has a limits row for the plan. */
  hasMeters: boolean;
};

export type UseAdminPlanFeatureAccessInput = {
  feature: ProductFeature;
  /** Plan slugs that have their own limits in the feature's policy. */
  meteredSlugs: readonly string[];
};

export type UseAdminPlanFeatureAccessResult = {
  t: TranslateFunction;
  /** False when this account may not manage plans: the section explains instead. */
  canManagePlans: boolean;
  rows: AdminPlanAccessRow[];
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
  choose: (planId: string, state: FeatureAccessState) => void;
  save: (planId: string) => void;
};

export type AdminPlanFeatureAccessProps = UseAdminPlanFeatureAccessInput & {
  /** Null while the policy editor is not ready. Adds an own limits row for a plan. */
  onAddMeters: ((slug: string) => void) | null;
};

export type AdminPlanFeatureAccessRowProps = {
  row: AdminPlanAccessRow;
  featureName: string;
  t: TranslateFunction;
  onChoose: (planId: string, state: FeatureAccessState) => void;
  onSave: (planId: string) => void;
  onAddMeters: ((slug: string) => void) | null;
};

export type AdminRoleAccessRow = {
  roleId: string;
  name: string;
  isSystem: boolean;
  /** Administrators are always allowed; a platform switch still applies. */
  isAdministrator: boolean;
  isAllowed: boolean;
  href: string;
};

export type UseAdminRoleFeatureAccessResult = {
  t: TranslateFunction;
  canReadRoles: boolean;
  rows: AdminRoleAccessRow[];
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
};

export type AdminRoleFeatureAccessProps = { feature: ProductFeature };
