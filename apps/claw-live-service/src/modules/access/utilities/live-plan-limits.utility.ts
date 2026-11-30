import type { LivePlanPolicy, LivePolicy } from '../../policy/types/live-policy.types';
import type { RecordedLengthLimit } from '../../sources/types/source-resolution.types';
import type { LiveAccessGrant, LivePlanLimits } from '../types/live-access.types';

/** The recorded-video limit source resolution applies for one caller. */
export function toRecordedLengthLimit(grant: LiveAccessGrant): RecordedLengthLimit {
  return {
    maxSeconds: grant.limits.recordedVideoMaxSeconds,
    cappedByPlan: grant.recordedLengthCappedByPlan,
  };
}

/**
 * A plan row's own limits, else the platform-wide ones, so a policy saved before the per-plan
 * limits existed behaves exactly as it did. A platform-wide recorded length of 0 turns recorded
 * videos off for every plan.
 */
export function livePlanLimits(config: LivePolicy, plan: LivePlanPolicy): LivePlanLimits {
  const everyone = config.recordedVideoMaxSeconds;
  return {
    recordedVideoMaxSeconds: everyone === 0 ? 0 : (plan.recordedVideoMaxSeconds ?? everyone),
    maxConcurrentSessions: plan.maxConcurrentSessions ?? config.maxSessionsPerUser,
  };
}

/** True when the plan's own recorded length is below the platform-wide one. */
export function isRecordedLengthCappedByPlan(config: LivePolicy, plan: LivePlanPolicy): boolean {
  const own = plan.recordedVideoMaxSeconds;
  return own !== undefined && own < config.recordedVideoMaxSeconds;
}
