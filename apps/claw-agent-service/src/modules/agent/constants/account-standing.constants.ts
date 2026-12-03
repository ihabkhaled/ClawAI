/** auth-service route naming which of the given accounts may no longer hold a credential (ADR-269). */
export const ACCOUNT_STANDING_PATH = '/api/v1/internal/users/blocked';

/** auth-service refuses more ids than this in one call. */
export const ACCOUNT_STANDING_BATCH_SIZE = 200;

export const ACCOUNT_STANDING_TIMEOUT_MS = 3_000;

/** How often credentials that never refresh (session keys, runner tokens) are re-judged. */
export const ACCOUNT_STANDING_SWEEP_MS = 60_000;

export const ACCOUNT_BLOCKED_REVOKE_REASON = 'account_blocked';
