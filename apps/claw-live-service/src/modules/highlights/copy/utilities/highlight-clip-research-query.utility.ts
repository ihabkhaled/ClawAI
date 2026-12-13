import { highlightBriefTerms } from '../../research/utilities/highlight-brief-terms.utility';
import { highlightMatchText } from '../../research/utilities/highlight-citation.utility';
import { sanitizeHighlightQuery } from '../../research/utilities/highlight-research-query.utility';
import {
  cleanHighlightText,
  cutHighlightText,
} from '../../research/utilities/highlight-untrusted-text.utility';
import {
  HIGHLIGHT_CLIP_QUERY_BRIEF_TERM_CHARS,
  HIGHLIGHT_CLIP_QUERY_BRIEF_TERMS,
  HIGHLIGHT_CLIP_QUERY_SPEECH_SAMPLE_CHARS,
  HIGHLIGHT_CLIP_QUERY_SPEECH_WORDS,
  HIGHLIGHT_CLIP_QUERY_TERMS,
  HIGHLIGHT_CLIP_QUERY_TOPIC_WORDS,
  HIGHLIGHT_CLIP_QUERY_WORD_LONGEST_CHARS,
  HIGHLIGHT_CLIP_QUERY_WORD_PATTERN,
  HIGHLIGHT_CLIP_QUERY_WORD_SHORTEST_CHARS,
  HIGHLIGHT_CLIP_RESEARCH_TOPIC_CHARS,
} from '../constants/highlight-clip-research.constants';
import type { HighlightClipQueryInput } from '../types/highlight-copy.types';

/**
 * The words the clip says most often; the order of first use breaks a tie. Words below the
 * shortest length are noise in every language, and words the query already has are skipped.
 */
function frequentWords(spoken: string, skip: ReadonlySet<string>): string[] {
  const counts = new Map<string, number>();
  for (const [word] of spoken.matchAll(HIGHLIGHT_CLIP_QUERY_WORD_PATTERN)) {
    const key = highlightMatchText(word);
    if (key.length < HIGHLIGHT_CLIP_QUERY_WORD_SHORTEST_CHARS || skip.has(key)) continue;
    // A spaceless script has no spaces to split on: its run is cut to a searchable length.
    const kept = cutHighlightText(key, HIGHLIGHT_CLIP_QUERY_WORD_LONGEST_CHARS);
    counts.set(kept, (counts.get(kept) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([word, count], index) => ({ word, count, index }))
    .sort((left, right) => right.count - left.count || left.index - right.index)
    .slice(0, HIGHLIGHT_CLIP_QUERY_SPEECH_WORDS)
    .map((entry) => entry.word);
}

/**
 * The search for one clip: what the video is about, the names the brief knows that this clip
 * says, the clip's category and its own most used words. Built from text a person or a model
 * wrote, so it ends in `sanitizeHighlightQuery` (no address, e-mail, operator, token or long
 * number) and never holds the source address, the user's note or the style request. Null when
 * nothing searchable is left.
 */
export function highlightClipResearchQuery(input: HighlightClipQueryInput): string | null {
  const spoken = cleanHighlightText(
    input.spoken.join(' ').slice(0, HIGHLIGHT_CLIP_QUERY_SPEECH_SAMPLE_CHARS),
    HIGHLIGHT_CLIP_QUERY_SPEECH_SAMPLE_CHARS,
  );
  const spokenKey = highlightMatchText(spoken);
  const topic = cleanHighlightText(
    input.brief?.topic ?? input.title ?? '',
    HIGHLIGHT_CLIP_RESEARCH_TOPIC_CHARS,
  )
    .split(' ')
    .slice(0, HIGHLIGHT_CLIP_QUERY_TOPIC_WORDS)
    .join(' ');
  const terms = highlightBriefTerms(
    input.brief,
    HIGHLIGHT_CLIP_QUERY_BRIEF_TERMS,
    HIGHLIGHT_CLIP_QUERY_BRIEF_TERM_CHARS,
  )
    .filter((term) => spokenKey.includes(highlightMatchText(term)))
    .slice(0, HIGHLIGHT_CLIP_QUERY_TERMS);
  const known = new Set([topic, ...terms].flatMap((text) => highlightMatchText(text).split(' ')));
  const category = input.category.toLowerCase().replaceAll('_', ' ');
  const query = [topic, ...terms, category, ...frequentWords(spoken, known)].join(' ');
  return sanitizeHighlightQuery(query);
}
