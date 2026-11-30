/** Nest injection token for the EntitlementsAdapter Live asks about a user. */
export const LIVE_ENTITLEMENTS_ADAPTER = Symbol('LIVE_ENTITLEMENTS_ADAPTER');

/** How old an answer a running session (heartbeat, audio) uses before asking again. */
export const LIVE_ACCESS_RECHECK_MS = 15_000;

/**
 * How long a running session keeps the last good answer while the account service cannot be asked.
 * After it, nothing is accrued, charged or accepted until the service answers again.
 */
export const LIVE_ACCESS_GRACE_MS = 5 * 60_000;

/** Upper bound on cached answers per replica. */
export const LIVE_ACCESS_CACHE_MAX_ENTRIES = 5000;

/** The detach reason of a session whose owner may no longer use Live. */
export const LIVE_ACCESS_REVOKED_REASON = 'ACCESS_REVOKED';
