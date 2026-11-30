import {
  FeatureAccessErrorCode,
  FeatureAccessState,
  FeatureDenialReason,
  ProductFeature,
} from '@claw/shared-types';

import { FeatureAccessStatus } from '@/enums/feature-access-status.enum';

/** Refusal codes of new work (ADR-242) to their translated sentence. */
export const FEATURE_ERROR_MESSAGE_KEYS: ReadonlyMap<string, string> = new Map(
  Object.values(FeatureAccessErrorCode).map((code) => [code, `featureAccess.errors.${code}`]),
);

/** A user id as the usage lookups accept it (the services take a cuid). */
export const ADMIN_USER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u;

/** The usage view's window name for an allowance that never renews. */
export const QUOTA_LIFETIME_WINDOW = 'LIFETIME';

/** Features in the order every list shows them. */
export const PRODUCT_FEATURES: readonly ProductFeature[] = [
  ProductFeature.LIVE_VIDEOS,
  ProductFeature.HIGHLIGHTS,
  ProductFeature.THREAD_GENERATION,
];

export const FEATURE_ACCESS_STATES: readonly FeatureAccessState[] = [
  FeatureAccessState.ENABLED,
  FeatureAccessState.LOCKED,
  FeatureAccessState.HIDDEN,
];

export const PRODUCT_FEATURE_NAME_KEYS: Readonly<Record<ProductFeature, string>> = {
  [ProductFeature.LIVE_VIDEOS]: 'featureAccess.names.LIVE_VIDEOS',
  [ProductFeature.HIGHLIGHTS]: 'featureAccess.names.HIGHLIGHTS',
  [ProductFeature.THREAD_GENERATION]: 'featureAccess.names.THREAD_GENERATION',
};

export const FEATURE_ACCESS_STATE_LABEL_KEYS: Readonly<Record<FeatureAccessState, string>> = {
  [FeatureAccessState.ENABLED]: 'featureAccess.state.ENABLED',
  [FeatureAccessState.LOCKED]: 'featureAccess.state.LOCKED',
  [FeatureAccessState.HIDDEN]: 'featureAccess.state.HIDDEN',
};

/** Why a feature is not offered, for the notice above content the user already made. */
export const FEATURE_DENIAL_REASON_KEYS: Readonly<Record<FeatureDenialReason, string>> = {
  [FeatureDenialReason.ROLE]: 'featureAccess.reason.ROLE',
  [FeatureDenialReason.PLAN_LOCKED]: 'featureAccess.reason.PLAN_LOCKED',
  [FeatureDenialReason.PLAN_HIDDEN]: 'featureAccess.reason.PLAN_HIDDEN',
  [FeatureDenialReason.PLATFORM_CLOSED]: 'featureAccess.reason.PLATFORM_CLOSED',
};

export const LISTED_FEATURE_STATUSES: ReadonlySet<FeatureAccessStatus> = new Set([
  FeatureAccessStatus.ALLOWED,
  FeatureAccessStatus.LOCKED,
  FeatureAccessStatus.UNKNOWN,
]);

export const CREATING_FEATURE_STATUSES: ReadonlySet<FeatureAccessStatus> = new Set([
  FeatureAccessStatus.ALLOWED,
  FeatureAccessStatus.UNKNOWN,
]);

/** A plan card never mentions a feature the viewer's role or a platform switch hides. */
export const OWN_CARD_OMITTED_REASONS: ReadonlySet<FeatureDenialReason> = new Set([
  FeatureDenialReason.ROLE,
  FeatureDenialReason.PLATFORM_CLOSED,
]);
