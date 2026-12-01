import type { GeminiThinkingRule } from './gemini-thinking.types';

/** The connector these rules are about. */
export const GEMINI_THINKING_CONNECTOR = 'GEMINI';

/**
 * Room added above a caller's answer budget for a model that cannot turn thinking off: its hidden
 * thinking shares `max_tokens` with the answer. Measured on a clip-text call (2026-12-01):
 * gemini-3.1-pro-preview at `low` thought 894 to 1,357 tokens and was cut off at 1,536; with this
 * room it finished three times in three. 2.5 Pro thought 600 to 884.
 */
export const GEMINI_PRO_THINKING_ROOM_TOKENS = 2048;

/**
 * Gemini models that think before answering unless told otherwise, on Gemini's OpenAI-compatible
 * surface. Every value was measured on 2026-12-01 against the live models, because each accepts
 * different ones: `none` switches 2.5 Flash off; 3, 3.5 and 3.6 Flash spend nothing hidden at
 * `minimal` (3 Flash at `low` still spent 650 to 930 of a copy call's 1,536); 3.7 and 3.8 Flash
 * refuse `minimal` with a 400 and take `low`; a Pro model gets `low`, and so does any newer
 * 3-family model, which every one of them accepts. A lite model does not think by default and is
 * left alone. The first match wins; each pattern is linear. Probe a new model before it is given
 * `minimal`.
 */
export const GEMINI_THINKING_RULES: readonly GeminiThinkingRule[] = Object.freeze([
  { pattern: /gemini-2\.5-flash(?!-lite)/u, effort: 'none', extraOutputTokens: 0 },
  {
    pattern: /gemini-2\.5-pro/u,
    effort: 'low',
    extraOutputTokens: GEMINI_PRO_THINKING_ROOM_TOKENS,
  },
  { pattern: /gemini-3(?:\.[56])?-flash(?!-lite)/u, effort: 'minimal', extraOutputTokens: 0 },
  { pattern: /gemini-3(?:\.\d)?-flash(?!-lite)/u, effort: 'low', extraOutputTokens: 0 },
  {
    pattern: /gemini-3(?:\.\d)?-pro/u,
    effort: 'low',
    extraOutputTokens: GEMINI_PRO_THINKING_ROOM_TOKENS,
  },
]);
