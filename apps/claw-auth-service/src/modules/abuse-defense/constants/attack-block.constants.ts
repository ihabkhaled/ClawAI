// invariant(security): a hard bound on one internal request; durations come from the caller settings.
export const ATTACK_BLOCK_MAX_ACCOUNTS = 100;
// invariant(security): a hard bound on one internal request; durations come from the caller settings.
export const ATTACK_BLOCK_MAX_DAYS = 365;
// invariant(security): a hard bound on one internal request; durations come from the caller settings.
export const ATTACK_LOOKBACK_MAX_DAYS = 90;
export const ATTACK_KIND_PATTERN = /^[A-Z][A-Z0-9_]{0,39}$/u;
