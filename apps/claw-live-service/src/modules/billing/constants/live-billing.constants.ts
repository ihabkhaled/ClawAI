/**
 * Live Intelligence billing (architecture doc section 6). Prices and free
 * seconds are NOT here: they live in the versioned LivePolicyVersion (rule 37
 * item 13). These are mechanics only.
 */

/** Seconds in one settlement block. */
export const LIVE_BLOCK_SECONDS = 60;

/** Prefix of every block's idempotency key: `live:<sessionId>:<blockIndex>`. */
export const LIVE_BLOCK_KEY_PREFIX = 'live';

/**
 * The provider/model pair a Live block is recorded under at auth-service. They
 * are LEDGER LABELS only: LIVE_INTELLIGENCE is a fixed-price surface, so auth
 * does no rate lookup and no connector-policy check. The price is the policy's
 * per-minute price, sent as `fixedCostMicroUsd` on reserve and finalize with
 * every token and unit count 0 (auth `FIXED_PRICE_SURFACES`, ADR-221).
 */
export const LIVE_PAYG_PROVIDER = 'CLAW_LIVE';
export const LIVE_PAYG_MODEL = 'live-intelligence';

/** Smallest output ceiling auth accepts; a Live block has no tokens. */
export const LIVE_PAYG_OUTPUT_TOKENS = 1;

/**
 * Consecutive meter failures (unreachable / unparseable / unpriced) on one
 * session before its AI stops (EXHAUSTED). Bounds free service during a meter
 * outage to this many blocks; seconds are never charged blind.
 */
export const LIVE_METER_FAILURE_LIMIT = 3;

/** Redis counter of consecutive meter failures per session. */
export const LIVE_METER_FAILURE_KEY_PREFIX = 'live:meterfail:';
export const LIVE_METER_FAILURE_TTL_SECONDS = 3600;

/** How old a plan answer billing prices a block with, before it asks again. */
export const LIVE_PLAN_CACHE_MS = 60_000;

/** Reason carried on a CREDITS_REQUIRED status when the session's spending cap is reached. */
export const LIVE_SPENDING_CAP_REASON = 'SPENDING_CAP';

/** The collector leaves a new owed charge this long to whoever is settling it right now. */
export const LIVE_OWED_FIRST_ATTEMPT_MS = 2 * 60_000;
export const LIVE_OWED_COLLECT_INTERVAL_MS = 60_000;
export const LIVE_OWED_COLLECT_BATCH = 100;

/** Wait after the Nth attempt; the last one repeats until the charge is collected or forgiven. */
export const LIVE_OWED_RETRY_DELAYS_MS: readonly number[] = [
  60_000, 120_000, 300_000, 900_000, 1_800_000, 3_600_000,
];

/** Owner decision 2026-12-11: a charge not collected after this many days is forgiven for good. */
export const LIVE_OWED_FORGIVE_AFTER_DAYS = 30;
export const LIVE_OWED_FORGIVE_AFTER_MS = LIVE_OWED_FORGIVE_AFTER_DAYS * 24 * 3_600_000;

/**
 * No attempt starts on a charge past the limit, and it is marked forgiven only this much later, so
 * an attempt that started just before the limit has ended and cannot take money for a forgiven row.
 */
export const LIVE_OWED_FORGIVE_MARGIN_MS = 3_600_000;

/** The wallet cannot pay now: ask again after this long. */
export const LIVE_OWED_NO_CREDIT_RETRY_MS = 6 * 3_600_000;

/**
 * Before a second hold is taken, auth must say twice, this far apart, that the first one is gone and
 * nothing was debited: a finalize still being written by auth has long ended by then.
 */
export const LIVE_OWED_RELEASE_CONFIRM_MS = 10 * 60_000;

/** The wallet record is read from this long before the owed row, whatever the two clocks say. */
export const LIVE_OWED_DEBIT_LOOKBACK_MS = 24 * 3_600_000;
export const LIVE_OWED_DEBIT_GROUP_KEY = 'owed';

/** Ledger key suffix of the free part of usage priced late. */
export const LIVE_OWED_FREE_KEY_SUFFIX = ':free';

/** Prisma unique-constraint violation code (idempotency key already used). */
export const PRISMA_UNIQUE_VIOLATION = 'P2002';
