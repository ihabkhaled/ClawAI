/** Shared names and limits of the security signals (ADR-283). */

export const SIGNAL_KINDS = {
  DECOY_HIT: 'decoy-hit',
  SECRET_LEAKED: 'secret-leaked',
  RATE_LIMIT_PRESSURE: 'rate-limit-pressure',
  FAKE_CRAWLER_FLOOD: 'fake-crawler-flood',
  ACCOUNT_FAILURES: 'account-sign-in-failures',
  ACCOUNT_BREACHED: 'account-sign-in-after-failures',
  SESSION_CHANGED: 'session-changed',
  EGRESS_AFTER_ATTACK: 'egress-after-attack',
} as const;

export const TRAFFIC_ROLLUPS_COLLECTION = 'watchdog_traffic_rollups';
export const SIGN_INS_COLLECTION = 'watchdog_sign_ins';
export const SESSION_CHANGES_COLLECTION = 'watchdog_session_changes';
export const SESSION_ORIGINS_COLLECTION = 'watchdog_session_origins';
export const OUTBOUND_DESTINATIONS_COLLECTION = 'watchdog_outbound_destinations';
export const SIGNAL_STATE_COLLECTION = 'watchdog_signal_state';

const DAY_SECONDS = 86_400;
export const TRAFFIC_ROLLUP_TTL_SECONDS = 31 * DAY_SECONDS;
export const SIGN_IN_TTL_SECONDS = 31 * DAY_SECONDS;
export const SESSION_TTL_SECONDS = 31 * DAY_SECONDS;
export const OUTBOUND_TTL_SECONDS = 90 * DAY_SECONDS;

/** Ids of the documents in `watchdog_signal_state`. */
export const AUTH_FEED_STATE_ID = 'auth-activity';
export const RESPONSE_SCAN_STATE_ID = 'response-scan';
export const OUTBOUND_STATE_ID = 'outbound-baseline';
