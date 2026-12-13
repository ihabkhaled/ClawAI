import {
  type HighlightResearchBrief,
  highlightResearchBriefSchema,
} from '../../contracts/schemas/highlight-research-brief.schema';
import {
  HIGHLIGHT_BRIEF_TERM_CHARS,
  HIGHLIGHT_BRIEF_TERM_SHORTEST_CHARS,
  HIGHLIGHT_BRIEF_TERMS_COUNT,
  HIGHLIGHT_BRIEF_TERMS_TOTAL_CHARS,
} from '../constants/highlight-research.constants';
import { highlightMatchText } from './highlight-citation.utility';
import { cleanHighlightText } from './highlight-untrusted-text.utility';

/** The brief's words in the order they help most: names and terms, then their aliases, then the topic. */
function briefWords(brief: HighlightResearchBrief): string[] {
  return [
    ...brief.entities.map((entity) => entity.name),
    ...brief.glossary.map((entry) => entry.term),
    ...brief.entities.flatMap((entity) => entity.aliases),
    ...brief.glossary.flatMap((entry) => entry.aliases),
    brief.topic,
  ];
}

/** A caller's number as a whole number from 0 to the ceiling; anything that is not a number is 0. */
function bounded(value: number, ceiling: number): number {
  return Number.isFinite(value) ? Math.min(Math.max(0, Math.floor(value)), ceiling) : 0;
}

/**
 * The names and terms of the stored brief (the topic, the glossary terms and aliases, the entity
 * names and aliases) as a short list for the speech context and the caption correction. Each one
 * goes through `cleanHighlightText`, the list has no duplicate (case, width and spacing are
 * ignored), at most `maxTerms` entries and `maxChars` characters in all, and a word that does not
 * fit is skipped, never cut. A null, unreadable or hostile brief is an empty list: the stored brief
 * is read through its schema, so a value that does not pass it is no brief at all.
 */
export function highlightBriefTerms(
  brief: unknown,
  maxTerms: number = HIGHLIGHT_BRIEF_TERMS_COUNT,
  maxChars: number = HIGHLIGHT_BRIEF_TERMS_TOTAL_CHARS,
): string[] {
  const read = highlightResearchBriefSchema.safeParse(brief);
  if (!read.success) return [];
  const count = bounded(maxTerms, HIGHLIGHT_BRIEF_TERMS_COUNT);
  const budget = bounded(maxChars, HIGHLIGHT_BRIEF_TERMS_TOTAL_CHARS);
  const seen = new Set<string>();
  const terms: string[] = [];
  let used = 0;
  for (const word of briefWords(read.data)) {
    if (terms.length >= count) break;
    // A longer word (a topic sentence) is not a term: skipped, never cut in the middle.
    if (word.length > HIGHLIGHT_BRIEF_TERM_CHARS) continue;
    const term = cleanHighlightText(word, HIGHLIGHT_BRIEF_TERM_CHARS);
    const key = highlightMatchText(term);
    // One separator is counted for every term, so the joined list stays inside the budget.
    const cost = term.length + 1;
    if (
      term.length < HIGHLIGHT_BRIEF_TERM_SHORTEST_CHARS ||
      seen.has(key) ||
      used + cost > budget
    ) {
      continue;
    }
    seen.add(key);
    terms.push(term);
    used += cost;
  }
  return terms;
}
