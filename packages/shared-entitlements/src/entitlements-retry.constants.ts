// invariant(wire): covers one auth-service container restart, not a business limit
export const ENTITLEMENTS_RETRY_DELAYS_MS = [400, 1200] as const;

/**
 * Statuses a reverse proxy answers while auth-service is restarting and has no
 * upstream yet. The request never reached it, so a GET may be repeated.
 */
export const ENTITLEMENTS_UPSTREAM_AWAY_STATUSES: ReadonlySet<number> = new Set([502, 503, 504]);
