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
export const HIGHLIGHT_GEMINI_CONNECTOR = 'GEMINI';
/** What a platform call of unknown cost counts against the daily budget. Unknown is never zero. */
export const HIGHLIGHT_PLATFORM_UNKNOWN_COST_MICRO_USD = 50_000n;

export const HIGHLIGHT_MODELS_SNAPSHOT_PATH = '/api/v1/internal/connectors/models-snapshot';
export const HIGHLIGHT_VALIDATE_EXPOSED_PATH =
  '/api/v1/internal/connectors/models/validate-exposed';
export const HIGHLIGHT_CATALOG_TIMEOUT_MS = 5000;
export const HIGHLIGHT_IMAGE_INPUT_MODALITY = 'IMAGE_INPUT';
/** Media generators are not chat picks. */
export const HIGHLIGHT_GENERATION_PROVIDER_PREFIXES: readonly string[] = [
  'IMAGE_',
  'VIDEO_',
  'FILE_',
  'AUDIO_',
];
