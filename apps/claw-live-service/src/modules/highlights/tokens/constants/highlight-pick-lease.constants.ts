/** Redis key prefix of one user's turn at billed picks (ADR-257). */
export const HIGHLIGHT_PICK_LEASE_KEY_PREFIX = 'highlight:pick-lease:';
/**
 * How long a turn lives if its holder dies without giving it back: chat's longest pick call (10
 * minutes) plus the settle tries that follow it. A stuck call never blocks a user for longer.
 */
export const HIGHLIGHT_PICK_LEASE_TTL_MS = 12 * 60_000;
/** The longest a pick waits for its turn: the call timeout. Then it is retried later. */
export const HIGHLIGHT_PICK_LEASE_MAX_WAIT_MS = 10 * 60_000;
/** How often a waiting pick asks again. */
export const HIGHLIGHT_PICK_LEASE_POLL_MS = 250;
