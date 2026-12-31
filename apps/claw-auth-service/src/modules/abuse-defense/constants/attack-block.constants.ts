// invariant(security): a hard bound on one internal request; durations come from the caller settings.
export const ATTACK_BLOCK_MAX_ACCOUNTS = 100;
// invariant(security): a hard bound on one internal request; durations come from the caller settings.
export const ATTACK_BLOCK_MAX_DAYS = 365;
// invariant(security): a hard bound on one internal request; durations come from the caller settings.
export const ATTACK_LOOKBACK_MAX_DAYS = 90;
// invariant(security): sessions and device rows each give at most ATTACK_BLOCK_MAX_ACCOUNTS accounts.
export const ATTACK_UNBLOCK_MAX_ACCOUNTS = 2 * ATTACK_BLOCK_MAX_ACCOUNTS;
// invariant(security): how far a ban's start may be from the watchdog's block time and still belong to it.
export const ATTACK_BLOCK_START_TOLERANCE_MS = 60_000;
export const ATTACK_KIND_PATTERN = /^[A-Z][A-Z0-9_]{0,39}$/u;
