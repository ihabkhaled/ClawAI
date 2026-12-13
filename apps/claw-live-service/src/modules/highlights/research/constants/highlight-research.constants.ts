// RESEARCH stage limits and the research-service call (05-research.md). Which models answer is
// policy data (platformModelChains.text); nothing here names one.

export const HIGHLIGHT_RESEARCH_IDENTIFY_KEY = 'identify';
export const HIGHLIGHT_RESEARCH_BRIEF_KEY = 'brief';
export const HIGHLIGHT_RESEARCH_QUERY_KEY_PREFIX = 'query:';
export const HIGHLIGHT_RESEARCH_QUERY_PHASE = 1;
export const HIGHLIGHT_RESEARCH_CONCURRENCY = 2;

/** research-service `POST /api/v1/internal/research/runs` (Service auth). */
export const HIGHLIGHT_RESEARCH_RUNS_PATH = '/api/v1/internal/research/runs';
/** Research is priced inside the job fee, never on the user's own research allowance. */
export const HIGHLIGHT_RESEARCH_PLATFORM_USER = 'platform:highlight-studio';
export const HIGHLIGHT_RESEARCH_WORKFLOW = 'SEARCH_ONLY';
export const HIGHLIGHT_RESEARCH_MODE = 'detailed';
export const HIGHLIGHT_RESEARCH_MAX_RESULTS = 6;
export const HIGHLIGHT_RESEARCH_TIMEOUT_MS = 45_000;
export const HIGHLIGHT_NOTE_TITLE_MAX_CHARS = 200;
export const HIGHLIGHT_NOTE_SNIPPET_MAX_CHARS = 700;
export const HIGHLIGHT_NOTE_HOST_MAX_CHARS = 253;
export const HIGHLIGHT_NOTE_URL_MAX_CHARS = 2_048;
/** A reply of more items than this is cut before it is read. */
export const HIGHLIGHT_RESEARCH_MAX_REPLY_ITEMS = 25;

/** Search runs per job by source length: up to `maxSeconds`, at most `queries`. */
export const HIGHLIGHT_RESEARCH_QUERY_CAPS: readonly { maxSeconds: number; queries: number }[] = [
  { maxSeconds: 30 * 60, queries: 4 },
  { maxSeconds: 60 * 60, queries: 6 },
];
export const HIGHLIGHT_RESEARCH_MAX_QUERIES = 8;

export const HIGHLIGHT_IDENTIFY_MAX_OUTPUT_TOKENS = 1_500;
export const HIGHLIGHT_BRIEF_MAX_OUTPUT_TOKENS = 6_000;
export const HIGHLIGHT_RESEARCH_REQUEST_PREFIX = 'hlp';

/** Speech sent to identify: this much from the start, the middle and the end. */
export const HIGHLIGHT_SAMPLE_PART_CHARS = 4_000;
export const HIGHLIGHT_SAMPLE_MAX_SEGMENTS = 6_000;
export const HIGHLIGHT_PROMPT_TITLE_MAX_CHARS = 300;
export const HIGHLIGHT_PROMPT_NOTE_MAX_CHARS = 500;

/** Web sources one brief is written from. */
export const HIGHLIGHT_BRIEF_MAX_SOURCES = 40;
/** A shorter quote proves nothing: it would be found in any page. */
export const HIGHLIGHT_BRIEF_MIN_QUOTE_CHARS = 12;
export const HIGHLIGHT_BRIEF_MAX_QUOTE_CHARS = 160;
export const HIGHLIGHT_BRIEF_MAX_SOURCE_REFS = 6;
/** Items read from one list of the model's reply; a longer list is refused. */
export const HIGHLIGHT_BRIEF_DRAFT_MAX_ITEMS = 200;
/** Below this the topic is uncertain and the brief says so. */
export const HIGHLIGHT_BRIEF_LOW_CONFIDENCE = 0.5;

/**
 * `highlightBriefTerms`: the names and terms of the stored brief, handed to the speech context and
 * to the caption correction. A term is at most this long; a shorter one proves nothing.
 */
export const HIGHLIGHT_BRIEF_TERM_CHARS = 60;
export const HIGHLIGHT_BRIEF_TERM_SHORTEST_CHARS = 2;
/** The terms together (separators included) never pass this, whatever the caller asks for. */
export const HIGHLIGHT_BRIEF_TERMS_TOTAL_CHARS = 1_200;
/** A caller's term count is cut to this. */
export const HIGHLIGHT_BRIEF_TERMS_COUNT = 80;
