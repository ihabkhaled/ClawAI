/**
 * The research-backed context of a stream or video (owner 2026-11-29): topic, background, explained
 * terms, cited facts, sources and the hundreds of keywords researched. Limits only; on/off, keyword
 * and query budgets, research depth and refresh interval are admin policy (`contextBrief`).
 */
export const CONTEXT_EVENT_KEY = 'context';
export const CONTEXT_MAX_SEGMENTS = 6_000;
/** Speech sent to one keyword call, and how many such windows one brief reads (sampled evenly). */
export const CONTEXT_KEYWORD_WINDOW_CHARS = 24_000;
export const CONTEXT_MAX_KEYWORD_WINDOWS = 12;
export const CONTEXT_KEYWORDS_PER_WINDOW = 120;
export const CONTEXT_KEYWORD_MAX_CHARS = 80;
export const CONTEXT_MAX_CARD_CHARS = 12_000;
export const CONTEXT_TITLE_ENTITIES: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['quot', '"'],
  ['apos', "'"],
  ['#39', "'"],
  ['#x27', "'"],
  ['nbsp', ' '],
  ['ndash', '\u2013'],
  ['mdash', '\u2014'],
  ['lsquo', '\u2018'],
  ['rsquo', '\u2019'],
  ['ldquo', '\u201C'],
  ['rdquo', '\u201D'],
]);
/** research-service refuses a longer expansion query. */
export const CONTEXT_QUERY_MAX_CHARS = 200;
export const CONTEXT_FALLBACK_KEYWORDS_PER_QUERY = 4;
export const CONTEXT_MAX_SOURCES = 20;
export const CONTEXT_SOURCE_EXCERPT_CHARS = 1_500;
export const CONTEXT_RESEARCH_MAX_RESULTS = 25;
/** research-service `ResearchWorkflowKind`: search, then read the pages found. */
export const CONTEXT_RESEARCH_WORKFLOW = 'SEARCH_THEN_FETCH';
/** research-service reads pages for up to 60 s per run. */
export const CONTEXT_RESEARCH_TIMEOUT_MS = 90_000;
export const CONTEXT_KEYWORD_MAX_OUTPUT_TOKENS = 3_000;
export const CONTEXT_QUERY_MAX_OUTPUT_TOKENS = 1_200;
export const CONTEXT_BRIEF_MAX_OUTPUT_TOKENS = 6_000;
export const CONTEXT_MAX_FACTS = 40;
export const CONTEXT_MAX_TERMS = 30;
/** A live stream gets its first context after five minutes, then on the policy interval. */
export const CONTEXT_FIRST_REFRESH_MS = 300_000;
/** A refresh needs this much more speech than the last one, so nothing is researched twice. */
export const CONTEXT_REFRESH_MIN_GROWTH = 1.15;
