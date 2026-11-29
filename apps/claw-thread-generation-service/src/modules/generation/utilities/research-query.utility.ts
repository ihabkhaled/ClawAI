import {
  RESEARCH_BLOCKER_QUERIES_MAX,
  RESEARCH_GAP_HINT_QUERIES_MAX,
  RESEARCH_GAP_SUBJECT_TERMS,
  RESEARCH_KEYWORDS_MAX,
  RESEARCH_QUERIES_MAX,
  RESEARCH_QUERIES_WITH_LOCAL_MAX,
  RESEARCH_SHORT_TOPIC_CHARS,
} from '../constants/research-queries.constants';
import type {
  ArticleBrief,
  LocalResearchQuery,
  ResearchLocale,
} from '../types/article-brief.types';
import {
  BRIEF_COUNTRY_PATTERN,
  BRIEF_LANGUAGE_PATTERN,
  BRIEF_LOCAL_QUERIES_MAX,
  BRIEF_QUERIES_MAX,
} from '../constants/article-brief.constants';
import { extractRepositories, extractSourceHints } from './research-hints.utility';
import { clampQuery, significantWords, topicSubject } from './research-text.utility';

function repositoryQueries(topic: string): string[] {
  return extractRepositories(topic).map((name) => `https://github.com/${name}`);
}

function uniqueQueries(
  candidates: readonly string[],
  max: number = RESEARCH_QUERIES_MAX,
): string[] {
  const seen = new Set<string>();
  const queries: string[] = [];
  for (const candidate of candidates) {
    const query = clampQuery(candidate);
    const key = query.toLowerCase();
    if (query.length === 0 || seen.has(key)) continue;
    seen.add(key);
    queries.push(query);
  }
  return queries.slice(0, max);
}

/** One of each in turn, so a spend stop part-way keeps both lists. */
function takeTurns(first: readonly string[], second: readonly string[]): string[] {
  const merged: string[] = [];
  for (let index = 0; index < Math.max(first.length, second.length); index += 1) {
    for (const list of [first, second]) {
      const query = list.at(index);
      if (query !== undefined) merged.push(query);
    }
  }
  return merged;
}

/** The planner's local queries with usable codes; anything badly formed is left out. */
export function localQueriesOf(
  raw: ReadonlyArray<{ query: string; lang: string; country: string }>,
): LocalResearchQuery[] {
  return raw
    .flatMap((entry): LocalResearchQuery[] => {
      const query = entry.query.trim();
      const language = entry.lang.trim().toLowerCase();
      const country = entry.country.trim().toLowerCase();
      if (query.length === 0 || !BRIEF_LANGUAGE_PATTERN.test(language)) return [];
      return [{ query, language, ...(BRIEF_COUNTRY_PATTERN.test(country) ? { country } : {}) }];
    })
    .slice(0, BRIEF_LOCAL_QUERIES_MAX);
}

/** Which language and country each local query is searched in, by the query as it is sent. */
export function localQueryLocales(brief: ArticleBrief): Map<string, ResearchLocale> {
  return new Map(
    (brief.localQueries ?? []).map(({ query, language, country }) => [
      clampQuery(query).toLowerCase(),
      { language, ...(country === undefined ? {} : { country }) },
    ]),
  );
}

/**
 * The queries of the first research pass (ADR-195). A short topic with no source hint is one
 * query, as before. Otherwise: one query per source the topic names (arXiv id, DOI, quoted title,
 * author and year), one for a repository it names, the subject sentence, and the key terms. At
 * most six, each at most 160 characters, no repeats.
 */
export function buildResearchQueries(topic: string): string[] {
  const flat = topic.trim();
  const hints = extractSourceHints(flat);
  const repositories = repositoryQueries(flat);
  if ([...flat].length <= RESEARCH_SHORT_TOPIC_CHARS && hints.length === 0) {
    return uniqueQueries([...repositories, flat]);
  }
  const keywords = significantWords(flat, RESEARCH_KEYWORDS_MAX).join(' ');
  return uniqueQueries([...hints, ...repositories, topicSubject(flat), keywords]);
}

/** The key terms of one blocker with the topic's subject in front, so a bare "cite sources" is still a search. */
function blockerQuery(subject: string, blocker: string): string {
  const terms = significantWords(blocker, RESEARCH_KEYWORDS_MAX, true);
  return terms.length === 0 ? '' : `${subject} ${terms.join(' ')}`.trim();
}

/**
 * The queries of the evidence-gap pass: the hints of the whole topic first (the missing source is
 * often one the topic named), one query per evidence-gap blocker (its key terms after the topic's
 * subject), then the subject. A blocker that names an arXiv id or a DOI contributes that hint.
 */
export function buildEvidenceGapQueries(topic: string, blockers: readonly string[]): string[] {
  const flat = topic.trim();
  const subject = significantWords(topicSubject(flat), RESEARCH_GAP_SUBJECT_TERMS).join(' ');
  const fromBlockers = blockers
    .slice(0, RESEARCH_BLOCKER_QUERIES_MAX)
    .flatMap((blocker) => [...extractSourceHints(blocker), blockerQuery(subject, blocker)]);
  return uniqueQueries([
    ...extractSourceHints(flat).slice(0, RESEARCH_GAP_HINT_QUERIES_MAX),
    ...repositoryQueries(flat),
    ...fromBlockers,
    topicSubject(flat),
  ]);
}

/**
 * The first research pass when a planner derived the article subject (2026-11-22): the source
 * hints and repositories the topic box names, then the planner's queries, then the subject
 * itself. The box text is never sent as a query here: it may be an instruction ("write it very
 * long"), and research about that is research about nothing the article covers.
 */
export function buildBriefResearchQueries(topic: string, brief: ArticleBrief): string[] {
  const flat = topic.trim();
  const english = [
    ...extractSourceHints(flat),
    ...repositoryQueries(flat),
    ...brief.researchQueries.slice(0, BRIEF_QUERIES_MAX),
    topicSubject(brief.subject),
  ];
  const local = (brief.localQueries ?? []).map(({ query }) => query);
  return local.length === 0
    ? uniqueQueries(english)
    : uniqueQueries(takeTurns(english, local), RESEARCH_QUERIES_WITH_LOCAL_MAX);
}

/**
 * The first research pass when the planner did not answer: the topic box's queries and the
 * conversation's, interleaved, so neither a subject typed in the box nor the chat's own subject
 * is lost whichever the box turns out to be.
 */
export function buildFallbackResearchQueries(topic: string, conversationSeed: string): string[] {
  const fromTopic = buildResearchQueries(topic);
  const fromConversation =
    conversationSeed.trim() === '' ? [] : buildResearchQueries(conversationSeed);
  const interleaved: string[] = [];
  const rounds = Math.max(fromTopic.length, fromConversation.length);
  for (let index = 0; index < rounds; index += 1) {
    for (const list of [fromTopic, fromConversation]) {
      const query = list.at(index);
      if (query !== undefined) interleaved.push(query);
    }
  }
  return uniqueQueries(interleaved);
}
