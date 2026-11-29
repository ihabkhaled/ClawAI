import { baseLanguage } from '../../../common/utilities/language.utility';
import { carriesLinkOrMarkup } from '../../../common/utilities/plain-text.utility';
import {
  CONTEXT_FALLBACK_KEYWORDS_PER_QUERY,
  CONTEXT_KEYWORD_MAX_CHARS,
  CONTEXT_QUERY_MAX_CHARS,
  CONTEXT_TITLE_ENTITIES,
} from '../constants/context-brief.constants';
import {
  CONTEXT_DEFAULT_LABELS,
  CONTEXT_LABELS,
} from '../constants/context-brief-labels.constants';
import type {
  ContextBriefContent,
  ContextFact,
  ContextSectionLabels,
  ContextSource,
} from '../types/context-brief.types';

/** The speech in windows of at most `maxChars`; with more than `maxWindows`, evenly sampled. */
export function transcriptWindows(
  lines: readonly string[],
  maxChars: number,
  maxWindows: number,
): string[] {
  const windows: string[] = [];
  let current = '';
  for (const line of lines) {
    const joined = current === '' ? line : `${current} ${line}`;
    if (joined.length <= maxChars || current === '') {
      current = joined;
      continue;
    }
    windows.push(current);
    current = line;
  }
  if (current !== '') windows.push(current);
  if (windows.length <= maxWindows) return windows;
  const step = (windows.length - 1) / Math.max(1, maxWindows - 1);
  return Array.from(
    { length: maxWindows },
    (_, index) => windows.at(Math.floor(index * step)) ?? '',
  );
}

/** One spelling per keyword (the first seen), most repeated first, at most `max`. */
export function mergeKeywords(lists: readonly (readonly string[])[], max: number): string[] {
  const found = new Map<string, { term: string; count: number; order: number }>();
  for (const raw of lists.flat()) {
    const term = raw.normalize('NFC').replaceAll(/\s+/gu, ' ').trim();
    if (term === '' || term.length > CONTEXT_KEYWORD_MAX_CHARS || carriesLinkOrMarkup(term))
      continue;
    const key = term.toLowerCase();
    const entry = found.get(key);
    if (entry === undefined) found.set(key, { term, count: 1, order: found.size });
    else entry.count += 1;
  }
  return [...found.values()]
    .sort((a, b) => b.count - a.count || a.order - b.order)
    .slice(0, max)
    .map((entry) => entry.term);
}

/** Without a planned set: the title, then the keywords in small groups after it. */
export function fallbackQueries(
  title: string,
  keywords: readonly string[],
  maxQueries: number,
): string[] {
  const queries = [title];
  for (
    let start = 0;
    start < keywords.length && queries.length < maxQueries;
    start += CONTEXT_FALLBACK_KEYWORDS_PER_QUERY
  ) {
    const group = keywords.slice(start, start + CONTEXT_FALLBACK_KEYWORDS_PER_QUERY).join(' ');
    queries.push(`${title} ${group}`.trim());
  }
  return queries.map((query) => query.slice(0, CONTEXT_QUERY_MAX_CHARS).trim()).filter(Boolean);
}

/** Page titles arrive with HTML entities. Only harmless ones are read: never `<` or `>`. */
export function readableTitle(raw: string): string {
  return raw
    .replaceAll(
      /&(amp|quot|apos|nbsp|ndash|mdash|lsquo|rsquo|ldquo|rdquo|#39|#x27);/gu,
      (whole, name: string) => CONTEXT_TITLE_ENTITIES.get(name) ?? whole,
    )
    .trim();
}

/** A fact survives only with at least one real source number: nothing unsupported is shown. */
export function citedFacts(facts: readonly ContextFact[], sourceCount: number): ContextFact[] {
  return facts.flatMap((fact) => {
    const sources = [...new Set(fact.sources)].filter((n) => n >= 1 && n <= sourceCount);
    return sources.length === 0 ? [] : [{ text: fact.text, sources }];
  });
}

function labelsFor(language: string): ContextSectionLabels {
  return (
    new Map(Object.entries(CONTEXT_LABELS)).get(baseLanguage(language) ?? '') ??
    CONTEXT_DEFAULT_LABELS
  );
}

/** The card body: plain text, headed sections, empty ones left out. */
export function renderContextBody(
  brief: ContextBriefContent,
  keywords: readonly string[],
  sources: readonly ContextSource[],
  language: string,
): string {
  const labels = labelsFor(language);
  const sections: [string, string[]][] = [
    [labels.topic, [brief.topic]],
    [labels.background, brief.context === '' ? [] : [brief.context]],
    [labels.terms, brief.explanation.map((item) => `• ${item.term}: ${item.text}`)],
    [
      labels.facts,
      brief.facts.map(
        (fact) => `• ${fact.text} ${fact.sources.map((n) => `[${String(n)}]`).join('')}`,
      ),
    ],
    [
      labels.sources,
      sources.map((source, index) => `${String(index + 1)}. ${source.title} (${source.host})`),
    ],
    [
      `${labels.keywords} (${String(keywords.length)})`,
      keywords.length > 0 ? [keywords.join(', ')] : [],
    ],
  ];
  // A blank line separates sections (the page splits on it), so none may appear inside one.
  return sections
    .filter(([, lines]) => lines.length > 0)
    .map(([heading, lines]) => `${heading}\n${lines.join('\n').replaceAll(/\n\s*\n/gu, '\n')}`)
    .join('\n\n');
}
