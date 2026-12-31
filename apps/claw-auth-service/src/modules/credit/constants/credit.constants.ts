import { PAYG_RESERVATION_SWEEP_INTERVAL_MS } from '@claw/shared-constants';
import { PaygSurface } from '@claw/shared-types';

// invariant(contract): surfaces whose caller writes no usage row of its own, so a call the platform pays gets its
// cost row from the credit hold (REQ-QUOTA-001). Text surfaces are recorded by the quota finalize.
export const PLATFORM_COST_SURFACES: ReadonlySet<PaygSurface> = new Set([
  PaygSurface.IMAGE,
  PaygSurface.VIDEO,
  PaygSurface.TTS,
  PaygSurface.TRANSCRIPTION,
  PaygSurface.TRANSCRIPTION_READ,
  PaygSurface.ROUTING,
]);

// ── Internal HTTP: routing-service model prices (ADR-079) ───────────────────

// invariant(contract): the registry name a hosted connector's published prices live under (routing seed v24).
export const PRICE_LIST_PROVIDERS: ReadonlyMap<string, string> = new Map([
  ['OLLAMA', 'OLLAMA_CLOUD'],
]);

// The INTERNAL route, guarded by routing-service's ServiceTokenGuard.
//
// The user-facing `/api/v1/router-models/costs` sits behind routing's global
// AuthGuard, which expects a user JWT and answers a service token with 401.
// Pointing here used to be the difference between a priced request and
// "credit checks are temporarily unavailable" on every paid model.
export const MODEL_COST_PATH_PREFIX = '/api/v1/internal/router-models/costs';

// Deliberately short. This call sits in front of a provider request, and a
// slow price lookup must not become the reason a chat feels slow. On timeout
// the PAYG path fails CLOSED rather than waiting: refusing one request is
// cheaper than serving an unpriced one.
// invariant(math): the caller (PaygMeter) gives auth 5 s in total, and a price lookup plus a policy lookup of 3 s each already
// fill it; raising either would turn a slow lookup into a failed reserve (money panel, ADR-299). Lowering it only refuses turns.
export const MODEL_COST_TIMEOUT_MS = 3_000;

// ── Internal HTTP: connector-service PAYG policy ────────────────────────────

export const CONNECTOR_PAYG_POLICY_PATH = '/api/v1/internal/connectors/payg-policy';
// invariant(math): same 5 s budget as the price lookup above; a shorter value serves the default policy and can debit a user on a
// connector an admin marked Included, a longer one can fail the reserve (money panel, ADR-299).
export const CONNECTOR_PAYG_POLICY_TIMEOUT_MS = 3_000;

// ── Scheduled jobs ──────────────────────────────────────────────────────────

// The sweeper reclaims holds a dead request abandoned.
export const CREDIT_SWEEP_INTERVAL_MS = PAYG_RESERVATION_SWEEP_INTERVAL_MS;

// Grant renewal runs on a DIFFERENT interval from the sweep, and the two hold
// DIFFERENT lock keys, so a cold boot cannot fire both in the same tick and
// have the slower one skipped as "contended" every single time. 7 minutes and
// 5 minutes share no small common multiple, so they drift apart instead of
// locking step.
// invariant(math): bound by @Interval at boot (a setting could not be live), staggered against the 5-minute sweep and kept above the
// 120 s job lock; renewal is idempotent per period, so it moves no money (money panel, ADR-299).
export const CREDIT_GRANT_RENEWAL_INTERVAL_MS = 7 * 60 * 1000;

// Lock TTL must exceed the longest plausible run. A batch of 200 wallet
// transactions is seconds, not minutes; two minutes leaves headroom for a
// loaded database without wedging the schedule if the container dies.
export const CREDIT_JOB_LOCK_TTL_SECONDS = 120;

// Bounded so one tick cannot hold a database connection for minutes. Whatever
// is left over is picked up by the next tick — the work is idempotent.
export const CREDIT_SWEEP_BATCH_SIZE = 200;
export const CREDIT_GRANT_RENEWAL_BATCH_SIZE = 200;

// invariant(math): tries to start a period on a wallet other requests keep moving, before the caller is answered with
// the wallet as it stands and the next call or the scheduler starts the period.
export const CREDIT_GRANT_ROLL_TRIES = 5;

// invariant(math): tries to split one hold between the grant and bought credit while the same user's other holds keep
// moving the grant counter, before the hold is refused as it was after one try.
export const CREDIT_HOLD_SPLIT_TRIES = 10;

// ── Ledger / API bounds ─────────────────────────────────────────────────────

export const CREDIT_REQUEST_ID_MAX_LENGTH = 128;
export const CREDIT_USER_ID_MAX_LENGTH = 64;
export const CREDIT_PROVIDER_MAX_LENGTH = 64;
export const CREDIT_MODEL_MAX_LENGTH = 256;
export const CREDIT_WORKFLOW_MAX_LENGTH = 64;
export const CREDIT_TOKEN_COUNT_MAX = 10_000_000;
export const CREDIT_MAX_OUTPUT_TOKENS_MAX = 1_000_000;
export const CREDIT_CALL_COUNT_MAX = 1_000;
// Per-unit quantities on reserve/finalize (unit metering). Bounded like every
// token count: an unbounded count times a per-unit rate is how an overflow
// becomes a free request. Each ceiling sits well above one real call:
// OpenAI caps `n` at 10 images, two hours is the longest clip a transcription
// accepts, and 100k characters is roughly 25 minutes of speech.
export const CREDIT_IMAGE_UNITS_MAX = 10;
export const CREDIT_AUDIO_SECONDS_MAX = 7_200;
/** One generated clip is seconds, not minutes; a bound keeps the hold arithmetic honest. */
export const CREDIT_VIDEO_SECONDS_MAX = 300;
export const CREDIT_TTS_CHARACTERS_MAX = 100_000;

// ── Fixed-price surfaces (ADR-221, rule 37 item 25) ──────────────────────────
//
// A fixed-price surface is priced by the CALLER's own versioned policy, not by
// a routing-service model rate. Live Intelligence bills a per-minute price the
// admin sets on live-service's `LivePolicyVersion`; there is no provider model
// behind it, so a rate lookup can only ever answer "unpriced". The caller sends
// the amount as `fixedCostMicroUsd` on reserve AND finalize:
//   - accepted only for a surface in FIXED_PRICE_SURFACES (else 400
//     CREDIT_FIXED_PRICE_NOT_ALLOWED), and REQUIRED there (400
//     CREDIT_FIXED_PRICE_REQUIRED);
//   - every token, call and unit count must be 0 (400 CREDIT_FIXED_PRICE_MIXED),
//     so one call can never be priced two ways;
//   - reserve holds exactly that amount with no rate lookup, never on the free
//     allowance (per-unit, rule 37 item 22), and with no connector-policy or
//     exempt-provider check (the provider is a ledger label, not a connector);
//     the kill switch and the administrator bypass still apply;
//   - finalize charges min(fixedCostMicroUsd, held): settlement never exceeds
//     the hold. Whether a reservation is fixed-price is derived from the
//     surface on its RESERVATION ledger row, so no schema change is needed.

/**
 * Surfaces whose price the caller states as `fixedCostMicroUsd`. HIGHLIGHT_STUDIO is Highlight
 * Studio's own work (source minutes, rendered clips), priced by live-service's versioned policy.
 * HIGHLIGHT_MODELS is NOT here: the user's picked models are priced per token like chat.
 * DEEP_RESEARCH is one job above the plan's monthly count, at an admin price (ADR-307).
 * RESEARCH is one search or page read, held only past the monthly money limit.
 */
export const FIXED_PRICE_SURFACES: readonly PaygSurface[] = Object.freeze([
  PaygSurface.LIVE_INTELLIGENCE,
  PaygSurface.HIGHLIGHT_STUDIO,
  PaygSurface.DEEP_RESEARCH,
  PaygSurface.RESEARCH,
]);
/** $100 in micro-USD: far above one 60-second Live block or one 10-minute analysis block. */
export const CREDIT_FIXED_COST_MICRO_USD_MAX = 100_000_000;
export const CREDIT_FIXED_PRICE_NOT_ALLOWED = 'CREDIT_FIXED_PRICE_NOT_ALLOWED';
export const CREDIT_FIXED_PRICE_REQUIRED = 'CREDIT_FIXED_PRICE_REQUIRED';
export const CREDIT_FIXED_PRICE_MIXED = 'CREDIT_FIXED_PRICE_MIXED';
export const CREDIT_PACKAGE_ID_MAX_LENGTH = 64;
export const CREDIT_EVENT_ID_MAX_LENGTH = 200;
// 19 digits is BIGINT's ceiling. A longer figure could not be stored, so
// refusing it at the schema is refusing it before it becomes a wrong balance.
export const CREDIT_MICRO_USD_DIGITS_MAX = 19;
export const CREDIT_PACKAGE_SLUG_MAX_LENGTH = 64;
export const CREDIT_PACKAGE_PRICE_MINOR_MAX = 1_000_000;

// ── Rate-cache key normalisation ────────────────────────────────────────────

// Decoration a provider puts on a model id without changing which model it is.
export const RATE_MODEL_ID_PATH_PREFIXES: readonly string[] = ['models/', 'model/'];

// `:batch` is a request mode of the same model, never a different one.
export const RATE_MODEL_ID_BATCH_SUFFIX = ':batch';

// `gpt-4o~latest`-style pointer variants: everything from the first `~` after
// the first character is a moving alias of the base model.
export const RATE_MODEL_ID_VARIANT_MARKER = '~';

// A trailing release date: `-20251001` or `-2024-08-06` (same rule as routing).
export const RATE_MODEL_ID_DATED_SUFFIX = /-(?:\d{8}|\d{4}-\d{2}-\d{2})$/;

// Upper bound on SCAN round trips when busting a model family's cached rates.
export const RATE_CACHE_SCAN_MAX_ITERATIONS = 1000;
export const RATE_CACHE_SCAN_COUNT = 200;

/** The system setting listing the users credit is charged for while the main switch is off (the pilot). */
export const PAYG_PILOT_USERS_SETTING_KEY = 'payg.credit.pilot_user_ids';

// invariant(security): bounds caller input; a reported cost above $1,000 for one call is a bug, not a cost.
export const PLATFORM_COST_MICRO_USD_MAX = 1_000_000_000;

/** Ledger reason of a hold undone because the same money was settled away while it was being taken. */
export const CREDIT_HOLD_OVERDRAWN_REASON = 'OVERDRAWN';
