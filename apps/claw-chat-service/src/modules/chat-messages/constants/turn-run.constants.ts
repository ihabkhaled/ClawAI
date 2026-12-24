export const TURN_RUN_KEY_PREFIX = 'chat:turn-run:';
// invariant(wire): every replica agrees on it, or one calls another's live run dead. A run renews it at a third.
export const TURN_RUN_LEASE_MS = 20_000;
// invariant(wire): how often a second delivery looks whether the first one ended; well below the lease.
export const TURN_RUN_RETRY_MS = 2_000;
