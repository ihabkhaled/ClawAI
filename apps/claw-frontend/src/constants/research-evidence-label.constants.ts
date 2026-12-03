/** Translated words for the codes research-service stores on a run, its evidence and its trace. */
const N = 'researchNotice';

/** A search provider's brand name by kind; brand names are the same in every language. */
export const RESEARCH_PROVIDER_KIND_BRANDS: ReadonlyMap<string, string> = new Map([
  ['OLLAMA_WEB', 'Ollama'],
  ['TAVILY', 'Tavily'],
  ['SEARXNG', 'SearXNG'],
  ['EXA', 'Exa'],
  ['FIRECRAWL', 'Firecrawl'],
  ['BRAVE', 'Brave'],
  ['SERPAPI', 'SerpApi'],
  ['GENERIC_HTTP', 'HTTP'],
]);

/** research-service `PLATFORM_PROVIDER_KIND_PREFIX`: a research platform's evidence. */
export const RESEARCH_PLATFORM_KIND_PREFIX = 'PLATFORM:';

export const RESEARCH_SOURCE_KEYS: ReadonlyMap<string, string> = new Map(
  ['search', 'fetch', 'scrape', 'repo'].map((source) => [source, `${N}.sources.${source}`]),
);

export const RESEARCH_MODE_KEYS: ReadonlyMap<string, string> = new Map(
  ['detailed', 'compressed'].map((mode) => [mode, `${N}.modes.${mode}`]),
);

export const RESEARCH_TRACE_STATUS_KEYS: ReadonlyMap<string, string> = new Map(
  ['ok', 'warning', 'error', 'skipped'].map((status) => [status, `${N}.traceStatus.${status}`]),
);

/** The trace statuses whose message is worth a sentence; the others show only the address. */
export const RESEARCH_TRACE_PROBLEM_STATUSES: ReadonlySet<string> = new Set(['warning', 'error']);

export const RESEARCH_TRACE_PHASE_KEYS: ReadonlyMap<string, string> = new Map([
  ['search', `${N}.phases.search`],
  ['search.expansion', `${N}.phases.searchExpansion`],
  ['fetch', `${N}.phases.fetch`],
  ['fetch.direct', `${N}.phases.fetchDirect`],
  ['fetch.reused', `${N}.phases.fetchReused`],
  ['fetch.dedupe', `${N}.phases.fetchDedupe`],
  ['frontier', `${N}.phases.frontier`],
  ['extract', `${N}.phases.extract`],
  ['validate', `${N}.phases.validate`],
  ['claim_model', `${N}.phases.claimModel`],
  ['platforms', `${N}.phases.platforms`],
  ['run.failed', `${N}.phases.runFailed`],
]);

/** Phases that carry a suffix (`scrape:article`, `crawl.sitemap`), by their first part. */
export const RESEARCH_TRACE_PHASE_PREFIX_KEYS: ReadonlyArray<readonly [string, string]> = [
  ['scrape:', `${N}.phases.extract`],
  ['crawl.', `${N}.phases.crawl`],
];

export const RESEARCH_TRACE_OTHER_PHASE_KEY = `${N}.phases.other`;

export const RESEARCH_TOOL_KEYS: ReadonlyMap<string, string> = new Map([
  ['web_search', `${N}.tools.webSearch`],
  ['search:cached', `${N}.tools.searchCached`],
  ['web_fetch', `${N}.tools.pageRead`],
  ['web_fetch:headless', `${N}.tools.browserRead`],
  ['web_fetch:user_url', `${N}.tools.linkRead`],
  ['web_fetch:site_crawl', `${N}.tools.siteCrawl`],
  ['web_extract', `${N}.tools.extract`],
  ['media:captions', `${N}.tools.captions`],
  ['media:speech_to_text', `${N}.tools.speech`],
  ['deep_research', `${N}.tools.deep`],
]);

export const RESEARCH_TOOL_PREFIX_KEYS: ReadonlyArray<readonly [string, string]> = [
  ['web_crawl:', `${N}.tools.siteCrawl`],
  ['scrape:', `${N}.tools.extract`],
];

/** `search:<provider kind>`, written in lower case. */
export const RESEARCH_SEARCH_TOOL_PREFIX = 'search:';
export const RESEARCH_SEARCH_WITH_TOOL_KEY = `${N}.tools.searchWith`;
export const RESEARCH_OTHER_TOOL_KEY = `${N}.tools.other`;

/** The address a trace message starts with. */
export const RESEARCH_TRACE_ADDRESS_PATTERN = /^https?:\/\/\S+/u;
