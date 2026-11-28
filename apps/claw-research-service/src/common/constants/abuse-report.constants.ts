/** auth-service route that records an abuse signal for an account (ADR-233). Service token, never via nginx. */
export const ABUSE_SIGNAL_PATH = '/api/v1/internal/abuse/signals';
/** The `source` auth-service stores with the signal; must match its `^[a-z0-9][a-z0-9._-]{0,39}$`. */
export const ABUSE_REPORT_SOURCE = 'research-service';
/** A report never holds a request open: it is sent after the answer path has moved on, and given up on quickly. */
export const ABUSE_REPORT_TIMEOUT_MS = 2000;
/** At most one report per user per code in this window, per process, so a scanner cannot flood auth-service. */
export const ABUSE_REPORT_THROTTLE_MS = 60_000;
/** Bound on remembered (code, user) pairs; past it expired ones are dropped and, if still full, new ones are not reported. */
export const ABUSE_REPORT_MAX_TRACKED = 10_000;
/** Longest wait for the DNS answer that tells a failed URL's host is internal; a slow resolver reads as "not internal". */
export const INTERNAL_TARGET_DNS_TIMEOUT_MS = 2000;
