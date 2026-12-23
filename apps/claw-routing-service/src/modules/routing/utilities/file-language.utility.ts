import {
  FILE_CORRECTION,
  FILE_CORRECTION_LANGUAGES,
  FILE_NOT_LATIN,
  FILE_UNKNOWN_LANGUAGE,
} from '../constants/file-text.constants';
import { FILE_LEXICONS } from '../constants/file-lexicon.constants';
import type { FileLexicon } from '../types/file-lexicon.types';
import { readTokens } from './file-lexicon.utility';
import { normalizeFileText } from './file-normalize.utility';
import { findFormatMentions } from './file-text.utility';

/** How much of the message is written in the words of one language, less what it does not know. */
function weightOf(text: string, lexicon: FileLexicon): number {
  const { tokens } = readTokens(text, findFormatMentions(text), lexicon);
  let weight = 0;
  for (const { kind, start, end } of tokens) {
    const isNeutral =
      kind === 'format' || kind === 'break' || lexicon.shared.has(text.slice(start, end));
    if (!isNeutral) weight += kind === 'unknown' ? start - end : end - start;
  }
  return weight;
}

/**
 * The language of a short message no model has read, by the word list that covers most of it. `und`
 * when the list does not cover half of it, or two languages do equally well.
 */
export function languageOfWords(message: string): string {
  const text = normalizeFileText(message);
  const [correction = ''] = FILE_CORRECTION.exec(text)?.[0].match(/[\p{L}\p{M}]+/u) ?? [];
  const corrected = FILE_CORRECTION_LANGUAGES.get(correction);
  if (corrected !== undefined) return corrected;
  const weights = new Map<string, number>();
  for (const lexicon of FILE_LEXICONS) {
    const known = weights.get(lexicon.language) ?? 0;
    weights.set(lexicon.language, Math.max(known, weightOf(text, lexicon)));
  }
  if (FILE_NOT_LATIN.test(text)) weights.delete('en');
  const [best, next] = [...weights].sort((left, right) => right[1] - left[1]);
  return best !== undefined && best[1] > 0 && best[1] > (next?.[1] ?? 0)
    ? best[0]
    : FILE_UNKNOWN_LANGUAGE;
}
