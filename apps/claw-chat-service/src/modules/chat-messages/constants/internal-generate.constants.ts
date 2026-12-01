import { PaygSurface } from '@claw/shared-types';

/**
 * Time limits for the internal `generate-stream` endpoint (ADR-175).
 *
 * These are protocol constants, not tenant settings and not environment
 * variables: the calling service mirrors the same numbers, and a value that
 * differs between the two hops makes the lower hop's failure unreadable
 * (an anonymous socket abort instead of a coded error frame).
 */

/**
 * No byte from the provider for this long means the model is stuck.
 *
 * Reset on EVERY chunk the provider sends, answer or thinking or an SSE
 * comment, because a reasoning model that is still thinking is still working.
 * Also covers the wait for the first byte.
 */
export const INTERNAL_GENERATE_IDLE_TIMEOUT_MS = 300_000;

/**
 * Absolute ceiling for ONE provider call, never reset.
 *
 * The PAYG hold is reclaimable after `PAYG_RESERVATION_TTL_MS` (15 min) plus the
 * sweeper interval, so a call must finish well inside that or its hold can be
 * swept mid-flight and settlement fails. No draft within the 32,768-token
 * output cap needs longer.
 */
export const INTERNAL_GENERATE_MAX_TOTAL_MS = 600_000;

/**
 * Ceiling for a provider that cannot stream (its connector says
 * `supportsStreaming: false`).
 *
 * No byte flows until the model has finished, so there is no activity to reset
 * a timer with and absolute time is the only guard that exists. The same figure
 * as the streaming ceiling, so a caller reasons about one number.
 */
export const INTERNAL_GENERATE_BUFFERED_MAX_MS = 600_000;

/**
 * An `activity` frame is written at most this often.
 *
 * A thinking model sends hundreds of tiny frames a second. The caller only
 * needs proof of life inside a 300 s window, so one frame a second is the same
 * information without a write per token.
 */
export const INTERNAL_GENERATE_ACTIVITY_MIN_INTERVAL_MS = 1_000;

/**
 * How much of a non-stream body is kept to recognise a provider that answered a
 * `stream: true` request with one plain JSON document.
 */
export const INTERNAL_GENERATE_RAW_BODY_CAP_CHARS = 4_000_000;

export const INTERNAL_GENERATE_NDJSON_CONTENT_TYPE = 'application/x-ndjson; charset=utf-8';

/** Machine codes the caller keys on. Free text is never forwarded as a code. */
export const INTERNAL_GENERATE_CODE_IDLE_TIMEOUT = 'MODEL_IDLE_TIMEOUT';
export const INTERNAL_GENERATE_CODE_HARD_CEILING = 'MODEL_HARD_CEILING';
export const INTERNAL_GENERATE_CODE_REASONED_NO_ANSWER = 'MODEL_REASONED_NO_ANSWER';
export const INTERNAL_GENERATE_CODE_CLIENT_ABORTED = 'CLIENT_ABORTED';
export const INTERNAL_GENERATE_CODE_EMPTY_RESPONSE = 'CLOUD_PROVIDER_EMPTY_RESPONSE';
export const INTERNAL_GENERATE_CODE_FAILED = 'INTERNAL_GENERATE_FAILED';
export const INTERNAL_GENERATE_CODE_PROVIDER_UNREACHABLE = 'PROVIDER_UNREACHABLE';

/** A machine code is upper snake case, 3 to 60 characters. */
export const INTERNAL_GENERATE_CODE_PATTERN = /^[A-Z][A-Z0-9_]{2,59}$/;

/** The longest `message` an error frame carries. */
export const INTERNAL_GENERATE_ERROR_MESSAGE_MAX_CHARS = 300;

export const INTERNAL_GENERATE_FAILED_MESSAGE = 'The model call failed';
export const INTERNAL_GENERATE_UNREACHABLE_MESSAGE = 'The model provider could not be reached';

/**
 * Internal-generate surfaces that must pass chat's send gate (plan model access, exposure, quota).
 * Workspace actions check their own models and Threads jobs carry their own budget; Live Enhance
 * had no check at all (2026-11-29). A Highlight Studio pick passes a stricter one on top
 * (`assertCanUseHighlightPick`): compare access, a published price and, with images, vision.
 *
 * This list and `INTERNAL_GENERATE_QUOTA_ONLY_SURFACES` say whose tokens count against the token
 * quota: a surface counts exactly where chat checks it here, once per settled call. Per surface:
 * - LIVE_ENHANCE, HIGHLIGHT_MODELS: the user's per-token pick. Model and quota checked, counted.
 * - WORKSPACE_ACTION (owner decision 2026-11-30): quota checked and counted; the model is checked
 *   by workspace-service.
 * - THREADS (the plan's Threads allowance and the job's spend cap limit it): billed per token in
 *   credit, not checked, not counted.
 * - Fixed-price surfaces (HIGHLIGHT_STUDIO, LIVE_INTELLIGENCE) are not model tokens: auth refuses
 *   their hold without a fixed cost, so they never run here.
 *
 * A platform-paid call (`INTERNAL_GENERATE_PLATFORM_PAID_SURFACES`) is the exception: never counted.
 */
export const INTERNAL_GENERATE_PLAN_GATED_SURFACES: readonly PaygSurface[] = Object.freeze([
  PaygSurface.LIVE_ENHANCE,
  PaygSurface.HIGHLIGHT_MODELS,
]);

/** Surfaces whose token quota chat checks and counts, but whose model another service checks. */
export const INTERNAL_GENERATE_QUOTA_ONLY_SURFACES: readonly PaygSurface[] = Object.freeze([
  PaygSurface.WORKSPACE_ACTION,
]);

/**
 * The only surfaces whose caller may send `platformPaid: true` (owner decision 2026-11-30: ClawAI pays the
 * model calls of a Free Highlight job). Such a call checks the pick as the user's plan allows it, but no user
 * quota is read or counted and no wallet hold is taken. The caller bounds the total spend (live-service's daily
 * platform budget and its per-request dial cap); chat bounds one call to the stated `maxTokens`.
 */
export const INTERNAL_GENERATE_PLATFORM_PAID_SURFACES: readonly PaygSurface[] = Object.freeze([
  PaygSurface.HIGHLIGHT_MODELS,
]);

/**
 * The only surfaces whose caller may settle the credit hold itself (`settlement: 'CALLER'`,
 * ADR-250). A Highlight reply is usable only when it fits the schema live-service holds, so live
 * decides after reading it: CHARGE or RELEASE through `generate/settle`. Until then nothing is
 * charged and no token quota is counted; auth gives an unsettled hold back after 15 minutes.
 */
export const INTERNAL_GENERATE_CALLER_SETTLED_SURFACES: readonly PaygSurface[] = Object.freeze([
  PaygSurface.HIGHLIGHT_MODELS,
]);

/** `generate/settle` when auth did not confirm: the caller asks again. */
export const INTERNAL_GENERATE_CODE_SETTLEMENT_UNCONFIRMED = 'SETTLEMENT_UNCONFIRMED';

/**
 * Gemini models that think before answering unless told otherwise. Their hidden thinking shares
 * `max_tokens` with the answer: on 2026-12-01 gemini-3-flash-preview spent 3,932 of 4,096 tokens
 * thinking and every judge reply was cut short. With `thinking` not asked for, these picks send
 * `reasoning_effort` on Gemini's OpenAI-compatible surface. Every value was measured on
 * 2026-12-01 against the live models, because each accepts different ones: `none` switches 2.5
 * Flash off; 3, 3.5 and 3.6 Flash spend nothing hidden at `minimal` (3 Flash at `low` still spent
 * 650 to 930 of a copy call's 1,536); 3.7 and 3.8 Flash refuse `minimal` with a 400 and spend
 * nothing at `low`; a Pro model gets `low`, and so does any newer 3-family model, which every one
 * of them accepts. A lite model does not think by default and is left alone. The first match
 * wins; each pattern is linear.
 */
export const INTERNAL_GENERATE_GEMINI_EFFORT_RULES: ReadonlyArray<{
  pattern: RegExp;
  effort: string;
}> = Object.freeze([
  { pattern: /gemini-2\.5-flash(?!-lite)/u, effort: 'none' },
  { pattern: /gemini-2\.5-pro/u, effort: 'low' },
  { pattern: /gemini-3(?:\.[56])?-flash(?!-lite)/u, effort: 'minimal' },
  { pattern: /gemini-3(?:\.\d)?-(?:flash(?!-lite)|pro)/u, effort: 'low' },
]);

/** The connector those rules are about. */
export const INTERNAL_GENERATE_GEMINI_PROVIDER = 'GEMINI';

/** The surfaces the effort rules apply to. */
export const INTERNAL_GENERATE_LOW_THINKING_SURFACES: readonly PaygSurface[] = Object.freeze([
  PaygSurface.HIGHLIGHT_MODELS,
]);

/** Surfaces whose caller must name the call: the id keys the credit hold. */
export const INTERNAL_GENERATE_REQUEST_ID_SURFACES: readonly PaygSurface[] = Object.freeze([
  PaygSurface.HIGHLIGHT_MODELS,
]);

/** The only surfaces that may send `images[]`. */
export const INTERNAL_GENERATE_IMAGE_SURFACES: readonly PaygSurface[] = Object.freeze([
  PaygSurface.HIGHLIGHT_MODELS,
]);

/** JPEG only: at most 12, 300 KB each, 3 MB together (decoded bytes). */
export const INTERNAL_GENERATE_MAX_IMAGES = 12;
export const INTERNAL_GENERATE_MAX_IMAGE_BYTES = 300 * 1024;
export const INTERNAL_GENERATE_MAX_TOTAL_IMAGE_BYTES = 3 * 1024 * 1024;
export const INTERNAL_GENERATE_MAX_IMAGE_BASE64_CHARS =
  Math.ceil(INTERNAL_GENERATE_MAX_IMAGE_BYTES / 3) * 4;
/** Base64 of an FF D8 FF (JPEG) start. */
export const INTERNAL_GENERATE_JPEG_BASE64_PREFIX = '/9j/';
/** One character class and a fixed tail: linear on any input. */
export const INTERNAL_GENERATE_BASE64_PATTERN = /^[\d+/A-Za-z]+={0,2}$/;

/**
 * Prompt tokens held for one image, at the dear end of what providers bill: settlement is capped at
 * the hold, so a hold that left images out would absorb their cost. live-service reserves the same
 * figure against the job's cap (HIGHLIGHT_IMAGE_PROMPT_TOKENS); keep the two equal.
 */
export const INTERNAL_GENERATE_IMAGE_PROMPT_TOKENS = 2000;

export const HIGHLIGHT_PICK_NOT_ALLOWED_CODE = 'HIGHLIGHT_MODEL_NOT_ALLOWED';
export const HIGHLIGHT_PICK_NOT_PRICED_CODE = 'HIGHLIGHT_MODEL_NOT_PRICED';
export const HIGHLIGHT_PICK_NOT_VISION_CODE = 'HIGHLIGHT_MODEL_NOT_VISION';
