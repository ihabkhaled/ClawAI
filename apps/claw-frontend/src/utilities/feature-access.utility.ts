import {
  FeatureAccessState,
  FeatureDenialReason,
  type Permission,
  PRODUCT_FEATURE_PERMISSION,
  type ProductFeature,
  resolveFeatureAccess,
} from '@claw/shared-types';

import {
  CREATING_FEATURE_STATUSES,
  LISTED_FEATURE_STATUSES,
} from '@/constants/feature-access.constants';
import { FeatureAccessStatus, FeaturePageView } from '@/enums/feature-access-status.enum';
import type {
  FeatureAccessDecisionView,
  FeatureAccessResolveInput,
  FeatureAccessView,
} from '@/types/feature-access.types';

function decided(
  status: FeatureAccessStatus,
  reason: FeatureDenialReason | null = null,
): FeatureAccessDecisionView {
  return { status, reason };
}

function holdsFeaturePermission(input: FeatureAccessResolveInput): boolean {
  const needed = String(PRODUCT_FEATURE_PERMISSION[input.feature]);
  return input.permissions.includes(needed);
}

function planStateOf(input: FeatureAccessResolveInput): FeatureAccessState | undefined {
  return Object.entries(input.planAccess ?? {}).find(([key]) => key === input.feature)?.[1];
}

/** The answer while the account's entitlements are not here. A missing role grant is already known. */
function resolveWithoutEntitlements(input: FeatureAccessResolveInput): FeatureAccessDecisionView {
  if (input.isEntitlementsLoading) {
    return decided(FeatureAccessStatus.LOADING);
  }
  return holdsFeaturePermission(input)
    ? decided(FeatureAccessStatus.UNKNOWN)
    : decided(FeatureAccessStatus.HIDDEN, FeatureDenialReason.ROLE);
}

/**
 * The shared rule (ADR-242) read for the interface: platform open AND (administrator OR the role
 * grants it AND the plan says ENABLED). "Loading" and "could not check" are their own answers,
 * never a refusal.
 */
export function resolveFeatureAccessStatus(
  input: FeatureAccessResolveInput,
): FeatureAccessDecisionView {
  if (input.platform.isOpen === false) {
    return decided(FeatureAccessStatus.HIDDEN, FeatureDenialReason.PLATFORM_CLOSED);
  }
  if (input.platform.isLoading) {
    return decided(FeatureAccessStatus.LOADING);
  }
  if (!input.isAdmin && (input.isEntitlementsLoading || input.isEntitlementsError)) {
    return resolveWithoutEntitlements(input);
  }
  const decision = resolveFeatureAccess({
    feature: input.feature,
    isAdmin: input.isAdmin,
    permissions: input.permissions as readonly Permission[],
    planState: planStateOf(input),
    platformOpen: true,
  });
  if (decision.allowed) {
    return decided(
      input.platform.isUnavailable ? FeatureAccessStatus.UNKNOWN : FeatureAccessStatus.ALLOWED,
    );
  }
  const isLocked = decision.state === FeatureAccessState.LOCKED;
  return decided(
    isLocked ? FeatureAccessStatus.LOCKED : FeatureAccessStatus.HIDDEN,
    decision.reason,
  );
}

/**
 * A hidden feature's page stays reachable only for managing content made before. While that content
 * is still loading, the page waits rather than flashing "not available".
 */
export function resolveFeaturePageView(
  access: FeatureAccessView,
  content: { isLoading: boolean; isError: boolean; count: number },
): FeaturePageView {
  if (access.isLoading) {
    return FeaturePageView.LOADING;
  }
  if (!access.isHidden || content.count > 0 || content.isError) {
    return FeaturePageView.PAGE;
  }
  return content.isLoading ? FeaturePageView.LOADING : FeaturePageView.UNAVAILABLE;
}

/** A select value back to the state; anything unexpected keeps the current one. */
export function toFeatureAccessState(
  value: string,
  fallback: FeatureAccessState,
): FeatureAccessState {
  return Object.values(FeatureAccessState).find((state) => state === value) ?? fallback;
}

export function toFeatureAccessView(
  feature: ProductFeature,
  decision: FeatureAccessDecisionView,
): FeatureAccessView {
  return {
    ...decision,
    feature,
    isListed: LISTED_FEATURE_STATUSES.has(decision.status),
    canCreate: CREATING_FEATURE_STATUSES.has(decision.status),
    isLocked: decision.status === FeatureAccessStatus.LOCKED,
    isHidden: decision.status === FeatureAccessStatus.HIDDEN,
    isLoading: decision.status === FeatureAccessStatus.LOADING,
    isUnknown: decision.status === FeatureAccessStatus.UNKNOWN,
  };
}
