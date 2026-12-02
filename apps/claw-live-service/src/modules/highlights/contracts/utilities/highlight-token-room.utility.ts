import { HighlightErrorCode } from '@claw/shared-types';

import { HIGHLIGHT_TOKEN_MIN_ROOM } from '../constants/highlight-token-quota.constants';
import type { HighlightTokenQuota } from '../types/highlight-token.types';

/** The room left in the tightest enforced window, or null when nothing limits the user. */
export function highlightTokenRoom(quota: HighlightTokenQuota): number | null {
  if (quota.unlimited || quota.adminBypass) return null;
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

/**
 * Why a caller may not start or resume a job on the token allowance, or null (ADR-257). An
 * administrator is never refused, and an answer without quota figures does not refuse either: the
 * hold taken before every call still decides.
 */
export function highlightTokenGateError(caller: {
  isAdmin: boolean;
  tokenQuota: HighlightTokenQuota | null;
}): HighlightErrorCode | null {
  if (caller.isAdmin || caller.tokenQuota === null) return null;
  return hasHighlightTokenRoom(caller.tokenQuota)
    ? null
    : HighlightErrorCode.HIGHLIGHT_DAILY_TOKENS_EXHAUSTED;
}

/** Whether a hold of `tokens` fits every enforced window (what the atomic day check also does). */
export function highlightTokenHoldFits(quota: HighlightTokenQuota, tokens: number): boolean {
  const room = highlightTokenRoom(quota);
  return room === null || room >= tokens;
}
