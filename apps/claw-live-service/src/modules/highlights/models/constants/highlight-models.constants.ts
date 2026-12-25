import { BillingErrorCode, HighlightErrorCode } from '@claw/shared-types';

/**
 * Mechanics of Highlight Studio model calls. Which models the platform pays for is policy data
 * (platformModelChains), never listed here.
 */

/** chat-service `POST /api/v1/internal/chat/generate`: the one internal path that accepts images. */
export const HIGHLIGHT_CHAT_GENERATE_PATH = '/api/v1/internal/chat/generate';
/** Charges or releases the hold of a reply generated with `settlement: 'CALLER'` (ADR-250). */
export const HIGHLIGHT_CHAT_SETTLE_PATH = '/api/v1/internal/chat/generate/settle';
export const HIGHLIGHT_CHAT_SETTLE_TIMEOUT_MS = 15_000;
/** Waits before the second and third try of one settle. A repeated settle moves no money. */
export const HIGHLIGHT_SETTLE_RETRY_DELAYS_MS: readonly number[] = [250, 1000];
/** The collector first looks at an unconfirmed pick charge once auth has released its hold (15 minutes). */
export const HIGHLIGHT_PICK_OWED_FIRST_ATTEMPT_MS = 20 * 60_000;
/** Asks the caller of generate to settle: chat takes the hold and charges nothing by itself. */
export const HIGHLIGHT_CHAT_CALLER_SETTLEMENT = 'CALLER';
/** Above chat's own provider timeout, so a call chat will charge is not abandoned first. */
export const HIGHLIGHT_CHAT_GENERATE_TIMEOUT_MS = 10 * 60_000;
export const HIGHLIGHT_CHAT_WORKFLOW_PREFIX = 'highlight_';
/** chat-service's output ceiling. */
export const HIGHLIGHT_MODEL_MAX_OUTPUT_TOKENS = 32_768;

/** A longer reply is not parsed. */
export const HIGHLIGHT_MODEL_REPLY_MAX_CHARS = 200_000;
/** Base64 of an FF D8 FF (JPEG) start. */
export const HIGHLIGHT_JPEG_BASE64_PREFIX = '/9j/';

/** Quota refusals of chat's send gate: the job pauses, a retry within minutes cannot help. */
export const HIGHLIGHT_CHAT_QUOTA_CODE_PREFIX = 'QUOTA_';
/**
 * Two 402s of the credit meter that are ours: it could not price or check the call, or no price was
 * ever published for the model. Never a pause: the user can do nothing about either.
 */
export const HIGHLIGHT_CHAT_METER_UNAVAILABLE_CODE = BillingErrorCode.PAYG_PRICING_UNAVAILABLE;
export const HIGHLIGHT_CHAT_UNPRICED_CODE = BillingErrorCode.PAYG_MODEL_UNPRICED;
export const HIGHLIGHT_CHAT_NOT_PRICED_CODE = 'HIGHLIGHT_MODEL_NOT_PRICED';
/**
 * The plan's per-call size limit, also a 402. More credit cannot fix it, so it is a refusal and
 * never a "needs more credit" pause (an admin with $50 was told to add credit for it).
 */
export const HIGHLIGHT_CHAT_PLAN_CALL_LIMIT_CODE = BillingErrorCode.PLAN_CALL_LIMIT_EXCEEDED;
export const HIGHLIGHT_CHAT_NOT_VISION_CODE = 'HIGHLIGHT_MODEL_NOT_VISION';
/** The platform's own provider account is empty: refused upstream, so the user paid nothing. */
export const HIGHLIGHT_CHAT_PROVIDER_EXHAUSTED_CODE = 'PROVIDER_CREDIT_EXHAUSTED';
/** Network codes that mean the request never left this process. */
export const HIGHLIGHT_NOT_SENT_ERROR_CODES: readonly string[] = ['ECONNREFUSED', 'ENOTFOUND'];

export const HIGHLIGHT_CONNECTOR_CONFIG_PATH = '/api/v1/internal/connectors/config';
export const HIGHLIGHT_CONNECTOR_CONFIG_TIMEOUT_MS = 5000;
export const HIGHLIGHT_CONNECTOR_CONFIG_CACHE_MS = 60_000;
export const HIGHLIGHT_PLATFORM_CALL_TIMEOUT_MS = 3 * 60_000;
/** A provider answering these refuses the platform's key or has no credit for it. */
export const HIGHLIGHT_ACCOUNT_REFUSED_STATUSES: readonly number[] = [401, 402, 403];
/** Starts the cost row key of every dial of a pick the platform pays for. */
export const HIGHLIGHT_PLATFORM_PICK_KEY_PREFIX = 'pick:';
/** chat could not ask auth about the user, so it dialled nobody: nothing was billed. */
export const HIGHLIGHT_CHAT_NOT_DIALLED_CODE = 'ENTITLEMENTS_UNAVAILABLE';
/**
 * chat's codes for a provider that answered with nothing usable: an empty or blocked reply, or a
 * model that reasoned and wrote no answer. The provider may have billed it; chat charged nobody.
 */
export const HIGHLIGHT_CHAT_UNUSABLE_CODES: readonly string[] = [
  'CLOUD_PROVIDER_EMPTY_RESPONSE',
  'MODEL_REASONED_NO_ANSWER',
];
/**
 * chat's refusals of a platform-paid pick that asking again cannot change. Every other answer is
 * retried later (our key, account, load or deploy order), never a pause.
 */
export const HIGHLIGHT_CHAT_PLATFORM_REFUSALS: ReadonlyMap<string, HighlightErrorCode> = new Map([
  ['HIGHLIGHT_MODEL_NOT_ALLOWED', HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED],
  ['PLAN_TRIAL_EXPIRED', HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED],
  ['HIGHLIGHT_MODEL_NOT_PRICED', HighlightErrorCode.HIGHLIGHT_MODEL_NOT_PRICED],
  ['HIGHLIGHT_MODEL_NOT_VISION', HighlightErrorCode.HIGHLIGHT_MODEL_NOT_VISION],
  ['PROVIDER_MODEL_UNAVAILABLE', HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE],
  ['PROVIDER_REQUEST_TOO_LARGE', HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE],
]);
/** `pg_advisory_xact_lock` key prefix of one daily budget bucket. */
export const HIGHLIGHT_BUDGET_LOCK_PREFIX = 'highlight:platform-budget:';
export const HIGHLIGHT_GEMINI_CONNECTOR = 'GEMINI';
/** What a platform call of unknown cost counts against the daily budget. Unknown is never zero. */
export const HIGHLIGHT_PLATFORM_UNKNOWN_COST_MICRO_USD = 50_000n;

export const HIGHLIGHT_MODELS_SNAPSHOT_PATH =
  '/api/v1/internal/connectors/models-snapshot?view=highlight';
export const HIGHLIGHT_VALIDATE_EXPOSED_PATH =
  '/api/v1/internal/connectors/models/validate-exposed';
export const HIGHLIGHT_CATALOG_TIMEOUT_MS = 5000;
/** connector-service refuses a whole question over these lengths; such a pair is never offered. */
export const HIGHLIGHT_CATALOG_MAX_PROVIDER_CHARS = 64;
export const HIGHLIGHT_CATALOG_MAX_MODEL_CHARS = 128;
/** Picks admitted at once. */
export const HIGHLIGHT_ADMISSION_CONCURRENCY = 8;
export const HIGHLIGHT_IMAGE_INPUT_MODALITY = 'IMAGE_INPUT';
/** Media generators are not chat picks. */
export const HIGHLIGHT_GENERATION_PROVIDER_PREFIXES: readonly string[] = [
  'IMAGE_',
  'VIDEO_',
  'FILE_',
  'AUDIO_',
];
