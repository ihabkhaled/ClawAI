import {
  LONG_CARD_TRANSLATION_MAX_TOKENS,
  TRANSLATION_MAX_OUTPUT_TOKENS,
} from '../constants/processing.constants';

/**
 * A video report or context card is thousands of characters: a fixed budget cut its translation
 * short. About a token per two characters covers every script, within a ceiling.
 */
export function cardTranslationTokens(source: string): number {
  return Math.min(
    LONG_CARD_TRANSLATION_MAX_TOKENS,
    Math.max(TRANSLATION_MAX_OUTPUT_TOKENS, Math.ceil(source.length / 2)),
  );
}
