import { FeatureAccessErrorCode } from './feature-access-error-code.enum';
import { FeatureAccessState } from './feature-access-state.enum';
import { PRODUCT_FEATURE_PERMISSION } from './feature-access.constants';
import type { FeatureAccessDecision, FeatureAccessInput } from './feature-access.types';
import { FeatureDenialReason } from './feature-denial-reason.enum';

function deny(state: FeatureAccessState, reason: FeatureDenialReason): FeatureAccessDecision {
  return { allowed: false, state, reason };
}

/**
 * The one feature-access rule:
 * allowed = platformOpen AND (isAdmin OR (role has the permission AND plan state is ENABLED)).
 * It gates NEW work only. Reading, downloading, unpublishing and deleting what a
 * user already made, and every public Thread route, are never passed through it.
 */
export function resolveFeatureAccess(input: FeatureAccessInput): FeatureAccessDecision {
  if (!input.platformOpen) {
    return deny(FeatureAccessState.HIDDEN, FeatureDenialReason.PLATFORM_CLOSED);
  }
  const allowed = { allowed: true, state: FeatureAccessState.ENABLED, reason: null };
  if (input.isAdmin) {
    return allowed;
  }
  if (!input.permissions.includes(PRODUCT_FEATURE_PERMISSION[input.feature])) {
    return deny(FeatureAccessState.HIDDEN, FeatureDenialReason.ROLE);
  }
  if (input.planState === FeatureAccessState.ENABLED) {
    return allowed;
  }
  return input.planState === FeatureAccessState.LOCKED
    ? deny(FeatureAccessState.LOCKED, FeatureDenialReason.PLAN_LOCKED)
    : deny(FeatureAccessState.HIDDEN, FeatureDenialReason.PLAN_HIDDEN);
}

/** The stable error code a service answers with for a refusal. */
export function featureDenialErrorCode(reason: FeatureDenialReason): FeatureAccessErrorCode {
  switch (reason) {
    case FeatureDenialReason.ROLE: {
      return FeatureAccessErrorCode.FEATURE_NOT_PERMITTED;
    }
    case FeatureDenialReason.PLATFORM_CLOSED: {
      return FeatureAccessErrorCode.FEATURE_PLATFORM_CLOSED;
    }
    default: {
      return FeatureAccessErrorCode.FEATURE_NOT_IN_PLAN;
    }
  }
}
