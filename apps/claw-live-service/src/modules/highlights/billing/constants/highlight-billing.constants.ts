/**
 * Money mechanics of Highlight Studio billing. Prices and caps are NOT here: they live in the
 * versioned HighlightPolicyConfig (rule 37 item 13).
 */

/**
 * The pair a HIGHLIGHT_STUDIO hold is recorded under at auth-service. Ledger labels only: the surface
 * is fixed-price, so auth does no rate lookup. The provider must never be in
 * PAYG_EXEMPT_PROVIDERS, or the meter client would skip the hold.
 */
export const HIGHLIGHT_PAYG_PROVIDER = 'CLAW_HIGHLIGHTS';
export const HIGHLIGHT_PAYG_MODEL = 'highlight-studio';
export const HIGHLIGHT_PAYG_ANALYSIS_WORKFLOW = 'highlight_analysis';
export const HIGHLIGHT_PAYG_RENDER_WORKFLOW = 'highlight_render';
/** A platform step of the quality wave charged at its real cost (key prefix `hlx:`, ADR-303). */
export const HIGHLIGHT_PAYG_PLATFORM_WORKFLOW = 'highlight_platform';
/** Smallest output ceiling auth accepts; a fixed-price unit has no tokens. */
export const HIGHLIGHT_PAYG_OUTPUT_TOKENS = 1;
/** auth's ceiling for one `fixedCostMicroUsd` ($100). */
export const HIGHLIGHT_FIXED_CHARGE_MAX_MICRO_USD = 100_000_000n;
/** auth's ceiling for a requestId. */
export const HIGHLIGHT_CHARGE_KEY_MAX_CHARS = 128;

/**
 * auth reclaims a hold 15 minutes after it was taken, and a finalize after that charges nothing. A
 * hold older than this when its work ends is given back and taken again before it is settled.
 */
export const HIGHLIGHT_HOLD_RENEW_AGE_MS = 12 * 60_000;

/** Waits before the second and third finalize of one hold. A repeated finalize moves no money. */
export const HIGHLIGHT_FINALIZE_RETRY_DELAYS_MS: readonly number[] = [250, 1000];

/**
 * An open reservation whose job lease ended this long ago has no holder left (the lease is 60 s with
 * a 10 s heartbeat).
 */
export const HIGHLIGHT_ABANDONED_LEASE_GRACE_MS = 60_000;
export const HIGHLIGHT_SPEND_RECOVERY_INTERVAL_MS = 60_000;
export const HIGHLIGHT_SPEND_RECOVERY_BATCH = 50;

/** Ledger key of a model attempt: `<requestId>#<ticketId>`. One request may be paid more than once. */
export const HIGHLIGHT_MODEL_LEDGER_KEY_SEPARATOR = '#';
/** Reservation key prefix of a spend reserved without a request id (the plain port method). */
export const HIGHLIGHT_ANONYMOUS_SPEND_KEY_PREFIX = 'hl-spend:';

/** Prisma unique-constraint violation. */
export const HIGHLIGHT_UNIQUE_VIOLATION = 'P2002';
