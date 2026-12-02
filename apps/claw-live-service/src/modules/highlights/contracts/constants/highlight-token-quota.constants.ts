// The user's daily token allowance as Highlight Studio uses it (ADR-257). The counter is
// auth-service's quota window; nothing here counts anything.

/**
 * Characters per prompt token and prompt tokens of one JPEG sheet when a call's hold is sized.
 * They equal the money sizing (`billing/constants/highlight-pricing.constants.ts`, 3 and 2000) so
 * one call is sized one way; a spec keeps the two equal.
 */
export const HIGHLIGHT_TOKEN_CHARS_PER_PROMPT_TOKEN = 3;
export const HIGHLIGHT_TOKEN_IMAGE_PROMPT_TOKENS = 2000;

/** auth-service refuses a hold or a usage record above this many tokens. */
export const HIGHLIGHT_TOKEN_HOLD_MAX = 10_000_000;

/**
 * Under this much room a window counts as empty, as chat's smallest useful reply does
 * (`MIN_USEFUL_OUTPUT_TOKENS`): a new job does not start and a paused one does not resume.
 */
export const HIGHLIGHT_TOKEN_MIN_ROOM = 64;
