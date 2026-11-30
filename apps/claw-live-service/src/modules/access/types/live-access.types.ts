import type { UserEntitlements } from '@claw/shared-entitlements';
import type { FeatureDenialReason, LivePlanFeatureLimits } from '@claw/shared-types';

/** What Live keeps of one entitlements answer, and when it was given. */
export type LiveEntitlementsSnapshot = Pick<
  UserEntitlements,
  'isAdmin' | 'permissions' | 'featureAccess'
> & {
  planSlug: string | null;
  /** Epoch ms of the answer. */
  checkedAt: number;
};

/** The limits that apply to one user: the plan's own, else the platform-wide value. */
export type LivePlanLimits = Required<LivePlanFeatureLimits>;

export type LiveAccessGrant = {
  planSlug: string | null;
  limits: LivePlanLimits;
  /** True when the plan itself caps recorded videos below the platform-wide length. */
  recordedLengthCappedByPlan: boolean;
};

/** `GET /live/config`. It answers a caller who is denied too. */
export type LiveConfigView = {
  /** False while the feature is switched off or paused for everyone. */
  featureAvailable: boolean;
  accessAllowed: boolean;
  /** Why not; PLAN_LOCKED means "offer an upgrade", the others mean "hide". */
  reason: FeatureDenialReason | null;
  /** The caller's plan limits; null when access is refused. */
  limits: LivePlanLimits | null;
};
