import { HighlightErrorCode } from './highlight-error-code.enum';
import { HighlightFailureSide } from './highlight-failure-side.enum';

/**
 * The ONE place that says which Highlight codes are the user's side: their plan, credit, daily or
 * monthly limit, or their own video or link. Every other code, also one nobody classified, is the
 * SYSTEM's side (owner order 2026-12-15). A new user-caused code is added here and nowhere else.
 */
export const HIGHLIGHT_USER_SIDE_ERROR_CODES: readonly HighlightErrorCode[] = [
  HighlightErrorCode.HIGHLIGHT_PLAN_NOT_ALLOWED,
  HighlightErrorCode.HIGHLIGHT_INSUFFICIENT_CREDIT,
  HighlightErrorCode.HIGHLIGHT_APPROVAL_TOO_LOW,
  HighlightErrorCode.HIGHLIGHT_APPROVAL_TOO_HIGH,
  HighlightErrorCode.HIGHLIGHT_DAILY_TOKENS_EXHAUSTED,
  HighlightErrorCode.HIGHLIGHT_PLAN_USAGE_LIMIT_REACHED,
  HighlightErrorCode.HIGHLIGHT_CONCURRENCY_LIMIT,
  HighlightErrorCode.HIGHLIGHT_DAILY_JOB_LIMIT,
  HighlightErrorCode.HIGHLIGHT_MONTHLY_JOB_LIMIT,
  HighlightErrorCode.HIGHLIGHT_STORAGE_LIMIT,
  // The plan's own call limit or model list refused the pick.
  HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED,
  // The video or link the user chose.
  HighlightErrorCode.HIGHLIGHT_SOURCE_IS_LIVE,
  HighlightErrorCode.HIGHLIGHT_SOURCE_UPCOMING,
  HighlightErrorCode.HIGHLIGHT_SOURCE_STILL_PROCESSING,
  HighlightErrorCode.HIGHLIGHT_SOURCE_ENCRYPTED,
  HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO,
  HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
  HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
  HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
  HighlightErrorCode.HIGHLIGHT_SOURCE_NOT_FOUND,
  HighlightErrorCode.HIGHLIGHT_SOURCE_LOGIN_REQUIRED,
  HighlightErrorCode.HIGHLIGHT_SOURCE_GEO_BLOCKED,
  HighlightErrorCode.HIGHLIGHT_UPLOAD_INFECTED,
  // An unresumed pause for credit or tokens.
  HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED,
];

/** USER for the codes above, SYSTEM for everything else, including a string no enum names. */
export function highlightFailureSideOf(code: string): HighlightFailureSide {
  return (HIGHLIGHT_USER_SIDE_ERROR_CODES as readonly string[]).includes(code)
    ? HighlightFailureSide.USER
    : HighlightFailureSide.SYSTEM;
}
