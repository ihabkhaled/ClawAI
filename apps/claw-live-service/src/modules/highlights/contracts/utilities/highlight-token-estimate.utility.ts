import {
  HIGHLIGHT_TOKEN_CHARS_PER_PROMPT_TOKEN,
  HIGHLIGHT_TOKEN_HOLD_MAX,
  HIGHLIGHT_TOKEN_IMAGE_PROMPT_TOKENS,
} from '../constants/highlight-token-quota.constants';
import type { HighlightCallSize } from '../types/highlight-pricing.types';

/**
 * The most tokens one call can use: its prompt (images counted as tokens) and every allowed output
 * token. The hold of a Free call and the job's token estimate both use this one function.
 */
export function highlightCallTokenBound(size: HighlightCallSize): number {
  const prompt =
    Math.ceil(size.promptChars / HIGHLIGHT_TOKEN_CHARS_PER_PROMPT_TOKEN) +
    size.imageCount * HIGHLIGHT_TOKEN_IMAGE_PROMPT_TOKENS;
  return Math.min(prompt + size.maxOutputTokens, HIGHLIGHT_TOKEN_HOLD_MAX);
}
