import type { Permission } from '../enums/permission.enum';
import type { FeatureAccessState } from './feature-access-state.enum';
import type { FeatureDenialReason } from './feature-denial-reason.enum';
import type { ProductFeature } from './product-feature.enum';

/** One plan's state for every product feature (the admin plan API). */
export type FeatureAccessMap = Record<ProductFeature, FeatureAccessState>;

export type FeatureAccessInput = {
  feature: ProductFeature;
  isAdmin: boolean;
  permissions: readonly Permission[];
  /** The PLAN's state. Absent (no plan, older payload) reads as HIDDEN: deny. */
  planState: FeatureAccessState | null | undefined;
  /** The feature's own platform switch. It applies to administrators too. */
  platformOpen: boolean;
};

export type FeatureAccessDecision = {
  allowed: boolean;
  /** What the interface shows: ENABLED when allowed, else LOCKED (offer upgrade) or HIDDEN. */
  state: FeatureAccessState;
  reason: FeatureDenialReason | null;
};

/**
 * A plan's Thread allowance, the only plan numbers that limit Thread generation. For each:
 * `null` = no cap, `0` = none. Both apply.
 */
export type ThreadGenerationPlanLimits = {
  /** Counted per UTC calendar month. */
  maxThreadGenerationsPerMonth: number | null;
  /** Counted over the life of the account, on plans that set it. */
  maxThreadGenerationsLifetime: number | null;
};

/**
 * Per-plan Live and Videos limits, kept in live-service's versioned policy.
 * Absent means the policy's platform-wide value applies.
 */
export type LivePlanFeatureLimits = {
  /** Longest recorded video the plan may play along with, in seconds. 0 = none. */
  recordedVideoMaxSeconds?: number;
  /** Live sessions one user of the plan may run at once. */
  maxConcurrentSessions?: number;
};
