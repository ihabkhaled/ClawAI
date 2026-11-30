/** auth-service route that records an abuse signal for an account (ADR-233). Service token, never via nginx. */
export const ABUSE_SIGNAL_PATH = '/api/v1/internal/abuse/signals';
/** The `source` auth-service stores with the signal. */
export const ABUSE_REPORT_SOURCE = 'chat-service';
export const ABUSE_REPORT_TIMEOUT_MS = 2000;
/** At most one report per user per this window, across every chat replica, so one account cannot flood auth. */
export const ABUSE_REPORT_WINDOW_SECONDS = 60;
export const ABUSE_REPORT_KEY_PREFIX = 'claw:chat:abuse:';
/** Claims the window for one (code, user) pair; answers OK only to the first caller. */
export const ABUSE_REPORT_CLAIM_SCRIPT =
  "return redis.call('SET', KEYS[1], '1', 'EX', ARGV[1], 'NX')";
