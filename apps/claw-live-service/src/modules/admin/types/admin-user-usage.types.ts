import type { FeatureDenialReason } from '@claw/shared-types';

import type { LivePlanPolicy } from '../../policy/types/live-policy.types';
import type { LivePlanLimits } from '../../access/types/live-access.types';

export type AdminUserUsageMonth = {
  month: string;
  freeSecondsUsed: number;
  paidSeconds: number;
};

/**
 * `GET /live/admin/users/:userId/usage`: one user's use of Live & Videos. No source, title or URL.
 * `planKnown` false means the account service could not be asked: the plan fields are null, never
 * the policy's default plan.
 */
export type LiveAdminUserUsageView = {
  userId: string;
  planKnown: boolean;
  planSlug: string | null;
  accessAllowed: boolean | null;
  reason: FeatureDenialReason | null;
  limits:
    (Pick<LivePlanPolicy, 'freeSecondsPerMonth' | 'paidMicroUsdPerMinute'> & LivePlanLimits) | null;
  openSessions: number;
  month: string;
  /** What this user's Live charges added up to this UTC month. */
  chargedMicroUsdThisMonth: number;
  /** The latest months that have usage, newest first. */
  months: AdminUserUsageMonth[];
};

/** The plan half of the view; every field is null when the plan is unknown. */
export type AdminUserPlanFacts = Pick<
  LiveAdminUserUsageView,
  'planKnown' | 'planSlug' | 'accessAllowed' | 'reason' | 'limits'
>;
