import { introducesLinksOrMarkup } from '../../../../common/utilities/plain-text.utility';
import { isInLanguage } from '../../../../common/utilities/language.utility';
import type { HighlightModelPrompt } from '../../contracts/types/highlight-model.types';
import { cleanHighlightStyle } from '../../research/utilities/highlight-untrusted-text.utility';
import {
  HIGHLIGHT_CAPTION_DOCUMENT_VERSION,
  HIGHLIGHT_CAPTION_TRANSLATION_SYSTEM_PROMPT,
  HIGHLIGHT_CAPTION_UNKNOWN_LANGUAGE,
} from '../constants/highlight-caption-translation.constants';
import type {
  HighlightCaptionDocument,
  HighlightCaptionLineToTranslate,
  HighlightCaptionReply,
  HighlightSpokenPhrase,
} from '../types/highlight-caption.types';
import { highlightCaptionText } from './highlight-caption-sanitize.utility';
import { highlightDominantLanguage } from './highlight-caption-timing.utility';

/** The speech goes into the user message only, as JSON inside delimiters. */
export function highlightTranslationPrompt(
  lines: readonly HighlightCaptionLineToTranslate[],
  targetLanguage: string,
  styleInstructions?: string | null,
): HighlightModelPrompt {
  const style = cleanHighlightStyle(styleInstructions);
  const styleLine = style === '' ? '' : `STYLE: ${style}\n`;
  // Caption text holds no `<` or `>` (it was cleaned), so it cannot close the delimiter.
  return {
    system: HIGHLIGHT_CAPTION_TRANSLATION_SYSTEM_PROMPT,
    user: `TARGET_LANGUAGE: ${targetLanguage}\n${styleLine}<captions>\n${JSON.stringify(lines)}\n</captions>`,
  };
}

/**
 * The usable translations of one reply: only ids that were asked for, no link or markup the speech
 * did not carry, cleaned like any caption text. A reply that is not really written in the target
 * language (an echo of the speech) is refused whole.
 */
export function highlightAcceptedTranslations(
  asked: readonly HighlightCaptionLineToTranslate[],
  reply: HighlightCaptionReply,
  targetLanguage: string,
): Map<number, string> {
  const sources = new Map(asked.map((line) => [line.id, line.text]));
  const accepted = new Map<number, string>();
  for (const item of reply.items) {
    const source = sources.get(item.id);
    if (source === undefined || accepted.has(item.id)) continue;
    // The reply is bounded by its schema before it is scanned.
    if (introducesLinksOrMarkup(item.text, source)) continue;
    const text = highlightCaptionText(item.text);
    if (text !== '') accepted.set(item.id, text);
  }
  const together = [...accepted.values()].join(' ');
  return isInLanguage(together, targetLanguage) ? accepted : new Map();
}

function plainCues(phrases: readonly HighlightSpokenPhrase[]): HighlightCaptionDocument['cues'] {
  return phrases.map(({ startMs, endMs, text }) => ({ startMs, endMs, text }));
}

/** Captions that need no translation, in the language asked for. */
export function highlightNativeCaptions(
  phrases: readonly HighlightSpokenPhrase[],
  targetLanguage: string,
): HighlightCaptionDocument {
  return {
    version: HIGHLIGHT_CAPTION_DOCUMENT_VERSION,
    targetLanguage,
    language: targetLanguage,
    translated: false,
    translationFailed: false,
    cues: plainCues(phrases),
  };
}

/**
 * The finished track. Every line that needed translating has one, or the whole track falls back to
 * the original speech and says so: a half-translated track would be worse than either.
 */
export function highlightTranslatedCaptions(
  phrases: readonly HighlightSpokenPhrase[],
  needed: readonly HighlightCaptionLineToTranslate[],
  translations: ReadonlyMap<number, string>,
  targetLanguage: string,
): HighlightCaptionDocument {
  if (needed.some((line) => !translations.has(line.id))) {
    const spoken = highlightDominantLanguage(phrases) ?? HIGHLIGHT_CAPTION_UNKNOWN_LANGUAGE;
    return {
      ...highlightNativeCaptions(phrases, targetLanguage),
      language: spoken,
      translationFailed: true,
    };
  }
  return {
    ...highlightNativeCaptions(phrases, targetLanguage),
    translated: true,
    cues: plainCues(
      phrases.map((phrase, index) => ({ ...phrase, text: translations.get(index) ?? phrase.text })),
    ),
  };
}
