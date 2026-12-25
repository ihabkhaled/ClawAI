/** routing-service `GET /api/v1/internal/router-models/costs/:provider/:model` (service token). */
export const HIGHLIGHT_MODEL_COST_PATH = '/api/v1/internal/router-models/costs';
export const HIGHLIGHT_MODEL_COST_TIMEOUT_MS = 3000;
export const HIGHLIGHT_MODEL_COST_CACHE_MS = 60_000;
/** Upper bound on cached rates per process. Above any catalogue, so one picker never empties it. */
export const HIGHLIGHT_MODEL_COST_CACHE_MAX_ENTRIES = 5000; // invariant(security): an upper bound keeps one process from growing for ever
/** routing-service takes this many models in one `POST .../costs/snapshots`. */
export const HIGHLIGHT_MODEL_COST_BATCH_SIZE = 200; // invariant(wire): stays under the 300 routing accepts in one request

/**
 * Characters per prompt token. chat-service sizes its hold at 4, so 3 is always the larger count:
 * a settlement is capped at that hold, which keeps the charge at or below the reserved maximum.
 */
export const HIGHLIGHT_CHARS_PER_PROMPT_TOKEN = 3;
/**
 * Prompt tokens of one JPEG sheet, at the dear end of what providers bill. chat-service holds the
 * same figure per image (HIGHLIGHT_IMAGE_PROMPT_TOKENS there); keep the two equal.
 */
export const HIGHLIGHT_IMAGE_PROMPT_TOKENS = 2000;
