import { HIGHLIGHT_SPACELESS_SCRIPT_PATTERN } from '../../research/constants/highlight-research-query.constants';
import type { HighlightBriefSource } from '../../research/types/highlight-research-stage.types';
import {
  highlightCitation,
  highlightDigitRuns,
  highlightMatchText,
  highlightPlainEntry,
} from '../../research/utilities/highlight-citation.utility';
import { cleanHighlightText } from '../../research/utilities/highlight-untrusted-text.utility';
import { fitHighlightLines } from '../../selection/utilities/highlight-judge-prompt.utility';
import {
  HIGHLIGHT_CLIP_KEYWORD_BREAKERS_PATTERN,
  HIGHLIGHT_CLIP_SHEET_CLAIM_CHARS,
  HIGHLIGHT_CLIP_SHEET_FACTS,
  HIGHLIGHT_CLIP_SHEET_KEYWORD_CHARS,
  HIGHLIGHT_CLIP_SHEET_KEYWORD_SHORTEST_CHARS,
  HIGHLIGHT_CLIP_SHEET_KEYWORDS,
  HIGHLIGHT_CLIP_SHEET_LINE_CHARS,
  HIGHLIGHT_CLIP_SHEET_PROMPT_CHARS,
  HIGHLIGHT_CLIP_SHEET_SHARED_WORD_SHORTEST_CHARS,
  HIGHLIGHT_CLIP_SHEET_SHARED_WORDS,
} from '../constants/highlight-clip-research.constants';
import {
  highlightClipFactDraftSchema,
  highlightClipSheetSchema,
} from '../schemas/highlight-clip-research.schema';
import type { HighlightClipResearchReply, HighlightClipSheet } from '../types/highlight-copy.types';

/**
 * A claim that says nothing its own quote says is a claim about something else. The claim's words
 * (three letters or more) must be found in the quote, at least two of them. A spaceless script has
 * no words to split, so the quote's word-for-word check stands alone there.
 */
function sharesWords(claim: string, quote: string): boolean {
  if (HIGHLIGHT_SPACELESS_SCRIPT_PATTERN.test(claim)) return true;
  const quoted = highlightMatchText(quote);
  const words = new Set(
    highlightMatchText(claim)
      .split(' ')
      .filter((word) => word.length >= HIGHLIGHT_CLIP_SHEET_SHARED_WORD_SHORTEST_CHARS),
  );
  const needed = Math.min(HIGHLIGHT_CLIP_SHEET_SHARED_WORDS, words.size);
  return needed > 0 && [...words].filter((word) => quoted.includes(word)).length >= needed;
}

function groundFacts(
  items: readonly unknown[],
  sources: readonly HighlightBriefSource[],
): HighlightClipSheet['facts'] {
  const facts: HighlightClipSheet['facts'] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (facts.length >= HIGHLIGHT_CLIP_SHEET_FACTS) break;
    const draft = highlightClipFactDraftSchema.safeParse(item);
    // Search results carry no trusted date, so news that may be newer than the video is left out.
    if (!draft.success || draft.data.volatility === 'BREAKING') continue;
    const found = highlightCitation(draft.data, sources);
    const claim = highlightPlainEntry(draft.data.claim, HIGHLIGHT_CLIP_SHEET_CLAIM_CHARS);
    if (found === null || claim === null || seen.has(highlightMatchText(claim))) continue;
    const quoted = new Set(highlightDigitRuns(draft.data.quote));
    const numbersQuoted = highlightDigitRuns(claim).every((digits) => quoted.has(digits));
    if (!numbersQuoted || !sharesWords(claim, draft.data.quote)) continue;
    seen.add(highlightMatchText(claim));
    facts.push({ claim, corroboration: found.hosts > 1 ? 'MULTI' : 'SINGLE' });
  }
  return facts;
}

/** Plain, short, free of the characters that break a tag string, and found in the text it is grounded in. */
function groundKeywords(items: readonly string[], groundedIn: string): string[] {
  const keywords: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (keywords.length >= HIGHLIGHT_CLIP_SHEET_KEYWORDS) break;
    const plain =
      item.length > HIGHLIGHT_CLIP_SHEET_KEYWORD_CHARS
        ? null
        : highlightPlainEntry(item.trim(), HIGHLIGHT_CLIP_SHEET_KEYWORD_CHARS);
    if (
      plain === null ||
      plain.length < HIGHLIGHT_CLIP_SHEET_KEYWORD_SHORTEST_CHARS ||
      HIGHLIGHT_CLIP_KEYWORD_BREAKERS_PATTERN.test(plain)
    ) {
      continue;
    }
    const key = highlightMatchText(plain);
    if (seen.has(key) || !groundedIn.includes(key)) continue;
    seen.add(key);
    keywords.push(plain);
  }
  return keywords;
}

/**
 * The platform model's draft checked against what it was given. A fact survives only when it quotes
 * one of its cited sources word for word, its numbers are in that quote, it shares words with the
 * quote and it is not news that may be newer than the video; model memory never enters. A keyword
 * survives only when the sources, the clip's own words or the brief's names contain it. Null when
 * nothing survives.
 */
export function groundHighlightClipSheet(
  reply: HighlightClipResearchReply,
  sources: readonly HighlightBriefSource[],
  known: { spoken: string; terms: readonly string[] },
): HighlightClipSheet | null {
  const groundedIn = highlightMatchText(
    [...sources.map((source) => source.text), known.spoken, ...known.terms].join(' '),
  );
  const sheet = highlightClipSheetSchema.safeParse({
    facts: groundFacts(reply.facts, sources),
    keywords: groundKeywords(reply.keywords, groundedIn),
  });
  return sheet.success && (sheet.data.facts.length > 0 || sheet.data.keywords.length > 0)
    ? sheet.data
    : null;
}

/**
 * The sheet as the copy prompt reads it (inside the data block): the facts two sites agree on
 * first, then the keywords, whole lines only.
 */
export function renderHighlightClipSheet(sheet: HighlightClipSheet | null | undefined): string {
  if (sheet === null || sheet === undefined) return '(none)';
  const ordered = [...sheet.facts].sort(
    (left, right) =>
      Number(right.corroboration === 'MULTI') - Number(left.corroboration === 'MULTI'),
  );
  const lines = [
    ...ordered.map((fact) =>
      cleanHighlightText(`fact: ${fact.claim}`, HIGHLIGHT_CLIP_SHEET_LINE_CHARS),
    ),
    ...(sheet.keywords.length === 0
      ? []
      : [
          cleanHighlightText(
            `keywords: ${sheet.keywords.join(', ')}`,
            HIGHLIGHT_CLIP_SHEET_PROMPT_CHARS,
          ),
        ]),
  ];
  return fitHighlightLines(lines, HIGHLIGHT_CLIP_SHEET_PROMPT_CHARS) || '(none)';
}
