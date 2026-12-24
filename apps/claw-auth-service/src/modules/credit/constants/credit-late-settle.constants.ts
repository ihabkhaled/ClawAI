/** With the reservation id it is the ledger's unique key: a hold is settled late once. */
export const CREDIT_LATE_SETTLE_SOURCE_PREFIX = 'late-settle:';

export const CREDIT_LATE_SETTLE_REASON = 'Settled after the hold had been given back';

// invariant(math): tries to book against a wallet another request moved at the same moment, before the item stays PENDING for the sweep
export const CREDIT_LATE_SETTLE_CONTENTION_TRIES = 3;

// invariant(wire): rows one admin page or one sweep reads
export const CREDIT_LATE_SETTLE_PAGE_SIZE = 100;

// invariant(contract): marks "the wallet moved, read it again" apart from a real answer (a settlement or null).
export const RETRY_AFTER_CONTENTION: unique symbol = Symbol('retry-after-contention');
