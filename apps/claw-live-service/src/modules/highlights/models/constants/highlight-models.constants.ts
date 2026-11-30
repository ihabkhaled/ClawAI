import { BillingErrorCode } from '@claw/shared-types';

/**
 * Mechanics of Highlight Studio model calls. Which models the platform pays for is policy data
 * (platformModelChains), never listed here.
 */

/** chat-service `POST /api/v1/internal/chat/generate`: the one internal path that accepts images. */
export const HIGHLIGHT_CHAT_GENERATE_PATH = '/api/v1/internal/chat/generate';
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
export const HIGHLIGHT_CHAT_NOT_VISION_CODE = 'HIGHLIGHT_MODEL_NOT_VISION';
/** The platform's own provider account is empty: refused upstream, so the user paid nothing. */
export const HIGHLIGHT_CHAT_PROVIDER_EXHAUSTED_CODE = 'PROVIDER_CREDIT_EXHAUSTED';
/** Network codes that mean the request never left this process. */
export const HIGHLIGHT_NOT_SENT_ERROR_CODES: readonly string[] = ['ECONNREFUSED', 'ENOTFOUND'];

export const HIGHLIGHT_CONNECTOR_CONFIG_PATH = '/api/v1/internal/connectors/config';
export const HIGHLIGHT_CONNECTOR_CONFIG_TIMEOUT_MS = 5000;
export const HIGHLIGHT_CONNECTOR_CONFIG_CACHE_MS = 60_000;
export const HIGHLIGHT_PLATFORM_CALL_TIMEOUT_MS = 3 * 60_000;
/** Starts the cost row key of every dial of a pick the platform pays for. */
export const HIGHLIGHT_PLATFORM_PICK_KEY_PREFIX = 'pick:';
/** Provider answers about OUR key, account or load: worth another try later. */
export const HIGHLIGHT_PLATFORM_RETRYABLE_STATUSES: readonly number[] = [401, 402, 403, 408, 429];
export const HIGHLIGHT_GEMINI_CONNECTOR = 'GEMINI';
/** What a platform call of unknown cost counts against the daily budget. Unknown is never zero. */
export const HIGHLIGHT_PLATFORM_UNKNOWN_COST_MICRO_USD = 50_000n;

export const HIGHLIGHT_MODELS_SNAPSHOT_PATH = '/api/v1/internal/connectors/models-snapshot';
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
