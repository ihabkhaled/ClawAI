import { LETTER_PATTERN } from '../../../../common/utilities/language.constants';
import { scriptLanguage } from '../../../../common/utilities/language.utility';
import {
  HIGHLIGHT_CAPTION_LATIN_FAMILY,
  HIGHLIGHT_CAPTION_MIN_LETTERS,
  HIGHLIGHT_CAPTION_SCRIPT_FAMILIES,
  HIGHLIGHT_CAPTION_SCRIPT_MAJORITY_SHARE,
  HIGHLIGHT_CAPTION_UNDECODED_CHARACTER,
} from '../constants/highlight-caption-script.constants';
import type {
  HighlightScreenedPhrases,
  HighlightSpokenPhrase,
} from '../types/highlight-caption.types';

function letterCount(text: string): number {
  return text.match(LETTER_PATTERN)?.length ?? 0;
}

/**
 * The writing system of a line: `arabic`, `cyrillic`, `latin`, or another script's language code.
 * Latin and mixed text are `latin` (the shared script cannot name a language); a line with no
 * letters has none and is `null`.
 */
export function highlightScriptFamily(text: string): string | null {
  if (letterCount(text) === 0) return null;
  const language = scriptLanguage(text);
  return language === null
    ? HIGHLIGHT_CAPTION_LATIN_FAMILY
    : (new Map(Object.entries(HIGHLIGHT_CAPTION_SCRIPT_FAMILIES)).get(language) ?? language);
}

/** A line a viewer cannot read as words: no letters worth showing, or sound the model could not decode. */
export function isUnintelligibleCaption(text: string): boolean {
  return (
    letterCount(text) < HIGHLIGHT_CAPTION_MIN_LETTERS ||
    text.includes(HIGHLIGHT_CAPTION_UNDECODED_CHARACTER)
  );
}

/**
 * Screens the heard phrases before anything else touches them (owner answer 4, 2026-12-13). Drops
 * every line that is unintelligible, and every line whose script is not the script most of the clip
 * is spoken in: Latin letters inside Arabic speech (a production clip had a line heard as
 * Azerbaijani, then "translated" into a sentence nobody said) or the reverse. A dropped line is
 * never translated. When no script holds a clear majority the clip really mixes scripts and only
 * unintelligible lines go. `family` is the spoken script, or null when there is none to name.
 */
export function highlightScreenPhrases(
  phrases: readonly HighlightSpokenPhrase[],
): HighlightScreenedPhrases {
  const readable = phrases.filter((phrase) => !isUnintelligibleCaption(phrase.text));
  const weights = new Map<string, number>();
  let total = 0;
  for (const phrase of readable) {
    const family = highlightScriptFamily(phrase.text);
    if (family === null) continue;
    const letters = letterCount(phrase.text);
    weights.set(family, (weights.get(family) ?? 0) + letters);
    total += letters;
  }
  const [top] = [...weights].sort((left, right) => right[1] - left[1]);
  const spoken =
    top !== undefined && top[1] >= total * HIGHLIGHT_CAPTION_SCRIPT_MAJORITY_SHARE ? top[0] : null;
  const kept =
    spoken === null
      ? readable
      : readable.filter((phrase) => highlightScriptFamily(phrase.text) === spoken);
  return { kept, family: spoken, dropped: phrases.length - kept.length };
}
