import { CITATION_MIN_QUOTE_CHARS } from '../constants/notes.constants';
import { TEXT_ELLIPSIS_PATTERN } from '../constants/text.constants';
import { normaliseText, readableText } from './research-text.utility';

/**
 * Whether a quote is really in a source's text: the same words in the same order,
 * whatever the quote marks, dashes, case, spacing, harakat or digit script. A
 * quote cut with an ellipsis must have every part, in order. A quote too short to
 * prove anything is refused. Linear: `indexOf` per part.
 */
export function quoteAppearsIn(quote: string, sourceText: string): boolean {
  const text = normaliseText(readableText(sourceText));
  // NFKC writes `…` as `...`, so the ellipsis is split after normalising.
  const parts = normaliseText(readableText(quote))
    .split(TEXT_ELLIPSIS_PATTERN)
    .map((part) => stripOuterQuotes(part.trim()))
    .filter((part) => part.length > 0);
  if (parts.join('').length < CITATION_MIN_QUOTE_CHARS) {
    return false;
  }
  let from = 0;
  for (const part of parts) {
    const at = text.indexOf(part, from);
    if (at === -1) {
      return false;
    }
    from = at + part.length;
  }
  return true;
}

function stripOuterQuotes(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && isQuoteMark(text.charAt(start))) {
    start += 1;
  }
  while (end > start && isQuoteMark(text.charAt(end - 1))) {
    end -= 1;
  }
  return text.slice(start, end).trim();
}

function isQuoteMark(character: string): boolean {
  return character === '"' || character === "'";
}
