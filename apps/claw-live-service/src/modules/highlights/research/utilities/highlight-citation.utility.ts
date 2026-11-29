import { carriesLinkOrMarkup } from '../../../../common/utilities/plain-text.utility';
import {
  HIGHLIGHT_BRIEF_MAX_QUOTE_CHARS,
  HIGHLIGHT_BRIEF_MIN_QUOTE_CHARS,
} from '../constants/highlight-research.constants';
import type {
  HighlightBriefSource,
  HighlightCitationDraft,
  HighlightCitationResult,
} from '../types/highlight-research-stage.types';
import { cleanHighlightText } from './highlight-untrusted-text.utility';

/** Two texts compare equal across width forms, letter case and spacing. */
export function highlightMatchText(text: string): string {
  return text.normalize('NFKC').toLowerCase().replaceAll(/\s+/gu, ' ').trim();
}

/** The value of a decimal digit of any script (each script's ten digits are consecutive). */
function digitValue(digit: string): number {
  const point = digit.codePointAt(0) ?? 0;
  let value = 0;
  while (value < 9 && /^\p{Nd}$/u.test(String.fromCodePoint(point - value - 1))) value += 1;
  return value;
}

/** The digit runs of a text, written with ASCII digits: Arabic-Indic 12 and `12` are one number. */
export function highlightDigitRuns(text: string): string[] {
  return (text.normalize('NFKC').match(/\p{Nd}+/gu) ?? []).map((run) =>
    Array.from(run, (digit) => String(digitValue(digit))).join(''),
  );
}

/**
 * A string of a model reply that may be stored: within its bound, with no link and no markup. One
 * that would need cleaning is refused (a model that adds a link is not trusted for that entry). The
 * length is checked before any scan.
 */
export function highlightPlainEntry(value: string, maxChars: number): string | null {
  if (value.length === 0 || value.length > maxChars || carriesLinkOrMarkup(value)) return null;
  const cleaned = cleanHighlightText(value, maxChars);
  // A bare domain or a data-block delimiter changes under cleaning: refuse the entry.
  const same = highlightMatchText(cleaned) === highlightMatchText(value);
  return cleaned !== '' && same ? cleaned : null;
}

/**
 * The cited sources of an entry, only when its quote really is in one of them. Null when the quote
 * is too short to prove anything, too long, or found in none of the cited sources.
 */
export function highlightCitation(
  draft: HighlightCitationDraft,
  sources: readonly HighlightBriefSource[],
): HighlightCitationResult | null {
  if (draft.quote.length > HIGHLIGHT_BRIEF_MAX_QUOTE_CHARS) return null;
  const quote = highlightMatchText(draft.quote);
  if (quote.length < HIGHLIGHT_BRIEF_MIN_QUOTE_CHARS) return null;
  const refs = new Set(draft.sources);
  const cited = sources.filter((source) => refs.has(source.ref));
  const holding = cited.filter((source) => highlightMatchText(source.text).includes(quote));
  if (holding.length === 0) return null;
  return {
    citedText: highlightMatchText(cited.map((source) => source.text).join(' ')),
    hosts: new Set(holding.map((source) => source.host)).size,
  };
}
