/**
 * ADR-255: a picked model that cannot answer is replaced for the rest of the job. Mechanics only:
 * which models may stand in is the platform chain (policy data) and the user's plan, never listed
 * here.
 */

/** Replacements of one pick: the pick, then its first replacement, then its second. */
export const HIGHLIGHT_PICK_MAX_REPLACEMENTS = 2;
/** Candidates asked about at once (one admission call); the rest of a long catalog is never read. */
export const HIGHLIGHT_FALLBACK_SHORTLIST = 40;
/** A replacement lost to another pick of the same job (same model) is chosen again this often. */
export const HIGHLIGHT_FALLBACK_CHOOSE_ATTEMPTS = 3;

/** Where a replacement came from (`highlight_pick_replacements.source`). */
export enum HighlightReplacementSource {
  PLATFORM_CHAIN = 'PLATFORM_CHAIN',
  CATALOG = 'CATALOG',
}

/**
 * chat's codes for a pick that failed for its own reasons: the provider or the model answered with
 * an error, timed out, ran out of credit at ITS account, or wrote nothing usable. Another model can
 * still answer. Anything else (the user's plan, wallet or quota, our meter, chat or auth being
 * unreachable) is never a reason to swap the model: another model would meet the same thing.
 */
export const HIGHLIGHT_CHAT_PICK_FAULT_CODES: readonly string[] = [
  'CLOUD_PROVIDER_UNAVAILABLE',
  'CLOUD_PROVIDER_ERROR',
  'CLOUD_PROVIDER_REQUEST_FAILED',
  'CLOUD_PROVIDER_EMPTY_RESPONSE',
  'MODEL_REASONED_NO_ANSWER',
  'PROVIDER_RATE_LIMITED',
  'PROVIDER_UNAVAILABLE',
  'PROVIDER_UNREACHABLE',
  'PROVIDER_MODEL_UNAVAILABLE',
  'PROVIDER_REQUEST_TOO_LARGE',
  'PROVIDER_CREDIT_EXHAUSTED',
  'MODEL_IDLE_TIMEOUT',
  'MODEL_HARD_CEILING',
  'OLLAMA_REQUEST_FAILED',
];

/** The pick's own failure when it kept answering unusably or used up its dials of a request id. */
export const HIGHLIGHT_PICK_FAULT_UNUSABLE = 'HIGHLIGHT_MODEL_REPLY_INVALID';
export const HIGHLIGHT_PICK_FAULT_DIALLED_OUT = 'HIGHLIGHT_MODEL_DIALLED_OUT';

/** The whole provider account is empty: no other model of it is tried for this job. */
export const HIGHLIGHT_FALLBACK_ACCOUNT_CODES: readonly string[] = ['PROVIDER_CREDIT_EXHAUSTED'];

/** connector-service's published state of a connector; DOWN ones are never candidates. */
export const HIGHLIGHT_CONNECTOR_DOWN_STATUS = 'DOWN';
export const HIGHLIGHT_HEALTH_SNAPSHOT_PATH = '/api/v1/internal/connectors/health-snapshot';
export const HIGHLIGHT_SNAPSHOT_EXPOSED = 'EXPOSED';
export const HIGHLIGHT_SNAPSHOT_CHAT_KIND = 'CHAT';
export const HIGHLIGHT_TEXT_MODALITY = 'TEXT';
