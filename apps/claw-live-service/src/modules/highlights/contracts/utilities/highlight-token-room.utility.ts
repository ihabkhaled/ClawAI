import { HighlightErrorCode } from '@claw/shared-types';

import { HIGHLIGHT_TOKEN_MIN_ROOM } from '../constants/highlight-token-quota.constants';
import type { HighlightTokenCaller, HighlightTokenQuota } from '../types/highlight-token.types';
import { isHighlightPlatformPaidPlan } from './highlight-platform-paid.utility';

/** The plan's monthly usage limit (REQ-QUOTA-001). Absent means not reached; an administrator has none. */
function isUsageLimitReached(quota: HighlightTokenQuota): boolean {
  return quota.providerCostReached === true && !quota.adminBypass;
}

/** The quota a job of this plan is judged by: one the platform pays costs no credit, so it keeps its windows. */
export function highlightQuotaForPlan<T extends HighlightTokenQuota>(
  planSlug: string | null | undefined,
  quota: T,
): T {
  return isHighlightPlatformPaidPlan(planSlug) ? { ...quota, boughtCreditContinues: false } : quota;
}

/** The room left in the tightest enforced window, or null when nothing limits the user. */
export function highlightTokenRoom(quota: HighlightTokenQuota): number | null {
  // Bought credit pays past the windows; each model call is checked and charged where it is made.
  if (quota.unlimited || quota.adminBypass || quota.boughtCreditContinues === true) return null;
  const limited = (quota.windows ?? [])
    .filter((entry): entry is { window: typeof entry.window; limit: number; used: number } => {
      return entry.limit !== null;
    })
    .map((entry) => entry.limit - entry.used);
  // An older auth-service sends no windows: the day is all that is known, never "no limit".
  const rooms = limited.length > 0 ? limited : [quota.dailyLimit - quota.used];
  return Math.max(0, Math.min(...rooms));
}

/**
 * The same rule chat applies before a model call, with no prompt: every enforced window (the day,
 * and the week and month where a plan sets them) must still have room, the tightest one decides,
 * and a limit of 0 means switched off. Below the smallest useful reply the window counts as empty.
 */
export function hasHighlightTokenRoom(quota: HighlightTokenQuota): boolean {
  const room = highlightTokenRoom(quota);
  return room === null || room >= HIGHLIGHT_TOKEN_MIN_ROOM;
}

/** True when every enforced window can take the whole estimate and the monthly limit is not reached. */
export function highlightTokenHoldFits(quota: HighlightTokenQuota, tokens: number): boolean {
  if (isUsageLimitReached(quota)) return false;
  const room = highlightTokenRoom(quota);
  return room === null || room >= tokens;
}

/**
 * The token windows alone, for new work whose money limit is not this gate's to answer (ADR-257):
 * a new job asks auth `may-start` instead, and a continued job was already started. An
 * administrator is never refused, and an answer without quota figures does not refuse either: the
 * hold taken before every call still decides.
 */
export function highlightTokenRoomError(caller: HighlightTokenCaller): HighlightErrorCode | null {
  if (caller.isAdmin || caller.tokenQuota === null) return null;
  return hasHighlightTokenRoom(caller.tokenQuota)
    ? null
    : HighlightErrorCode.HIGHLIGHT_DAILY_TOKENS_EXHAUSTED;
}

/**
 * The same, with the monthly usage limit named first, as chat names it: waiting for a token window
 * would not help. Auth publishes the limit as reached only when nothing lets the user through, so a
 * user with bought credit is not refused here.
 */
export function highlightTokenGateError(caller: HighlightTokenCaller): HighlightErrorCode | null {
  if (caller.isAdmin || caller.tokenQuota === null) return null;
  return isUsageLimitReached(caller.tokenQuota)
    ? HighlightErrorCode.HIGHLIGHT_PLAN_USAGE_LIMIT_REACHED
    : highlightTokenRoomError(caller);
}
