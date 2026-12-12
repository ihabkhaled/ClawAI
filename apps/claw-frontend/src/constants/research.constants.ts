import { ResearchMode } from '@/enums/research-mode.enum';
import { ResearchProviderKind } from '@/enums/research-provider-kind.enum';
import { ResearchRunStatus, ResearchWorkflowKind } from '@/enums/research-run.enum';
import type { ResearchOptions } from '@/types';

// AUTO, not NONE. Research was opt-in behind a selector most people never
// touched, so a question about today's news was answered from training data
// unless the user knew to change a dropdown first. AUTO is conservative — it
// searches on explicit evidence and stays quiet otherwise — and NONE is still
// there for anyone who wants the web off.
// The runs list holds up to 30 runs of up to 40 evidence items, each with a snippet of about 6 KB. Drawn whole that is
// 2.4 MB of text in the DOM and a 22 s main-thread block on a phone at 4x CPU (measured 2026-12-03); the source link
// still opens the whole page.
export const RESEARCH_RUN_SNIPPET_PREVIEW_CHARS = 600;

/**
 * The runs list polls only while a run is RUNNING, and only for a run that started less than this long ago.
 * A search run ends within a minute and a site crawl within five, so an older "RUNNING" row is an orphan (the
 * service restarted) that will never change: it must not keep a poll going forever.
 */
export const RESEARCH_RUN_POLL_MAX_AGE_MS = 10 * 60_000;
/** The only run status that can still change (research-service `ResearchRunStatus`). */
export const RESEARCH_RUN_ACTIVE_STATUS: string = ResearchRunStatus.RUNNING;

/** The runs list's words for what the service stores. */
export const RESEARCH_RUN_WORKFLOW_KEYS: ReadonlyMap<string, string> = new Map([
  [ResearchWorkflowKind.SEARCH_ONLY, 'research.runs.workflows.SEARCH_ONLY'],
  [ResearchWorkflowKind.SEARCH_THEN_FETCH, 'research.runs.workflows.SEARCH_THEN_FETCH'],
  [ResearchWorkflowKind.SEARCH_FETCH_EXTRACT, 'research.runs.workflows.SEARCH_FETCH_EXTRACT'],
  [ResearchWorkflowKind.REPO_CLONE_ANALYZE, 'research.runs.workflows.REPO_CLONE_ANALYZE'],
  [ResearchWorkflowKind.SITE_CRAWL, 'research.runs.workflows.SITE_CRAWL'],
]);
export const RESEARCH_RUN_STATUS_KEYS: ReadonlyMap<string, string> = new Map([
  [ResearchRunStatus.RUNNING, 'research.runs.statuses.RUNNING'],
  [ResearchRunStatus.COMPLETED, 'research.runs.statuses.COMPLETED'],
  [ResearchRunStatus.FAILED, 'research.runs.statuses.FAILED'],
]);

/**
 * The failure keys research-service may name in `errorMessageKey`, written out in full so the key
 * check can read them. A key this build does not know is ignored and the stored text is shown.
 */
export const RESEARCH_RUN_ERROR_KEYS: ReadonlySet<string> = new Set([
  'research.runError.PLAN_ALLOWANCE',
  'research.runError.PROVIDER_FAILED',
  'research.runError.HTTP_ERROR',
  'research.runError.HUMAN_CHECK',
  'research.runError.ADDRESS_NOT_ALLOWED',
  'research.runError.BLOCKED_BY_ROBOTS',
  'research.runError.TOO_LARGE',
  'research.runError.TIMEOUT',
  'research.runError.UNREACHABLE',
  'research.runError.SEARCH_FAILED',
  'research.runError.UNKNOWN',
]);

export const DEFAULT_RESEARCH_OPTIONS: ResearchOptions = { mode: ResearchMode.AUTO };

// Labels bind to the canonical `research.modes.*` i18n keys after the Phase 2
// rename (NONE/SEARCH/SEARCH_FETCH/SEARCH_EXTRACT). Tooltip keys describe
// each mode in plain language for the universal research dropdown.
export const RESEARCH_MODES: ReadonlyArray<{
  value: ResearchMode;
  labelKey: string;
  tooltipKey: string;
}> = [
  {
    value: ResearchMode.AUTO,
    labelKey: 'research.modes.auto',
    tooltipKey: 'research.toggle.tooltipAuto',
  },
  {
    value: ResearchMode.NONE,
    labelKey: 'research.modes.none',
    tooltipKey: 'research.toggle.tooltipNone',
  },
  {
    value: ResearchMode.SEARCH,
    labelKey: 'research.modes.search',
    tooltipKey: 'research.toggle.tooltipSearch',
  },
  {
    value: ResearchMode.SEARCH_FETCH,
    labelKey: 'research.modes.searchFetch',
    tooltipKey: 'research.toggle.tooltipSearchFetch',
  },
  {
    value: ResearchMode.SEARCH_EXTRACT,
    labelKey: 'research.modes.searchExtract',
    tooltipKey: 'research.toggle.tooltipSearchExtract',
  },
];

export const RESEARCH_PROVIDER_KINDS: ReadonlyArray<ResearchProviderKind> = [
  ResearchProviderKind.EXA,
  ResearchProviderKind.FIRECRAWL,
  ResearchProviderKind.BRAVE,
  ResearchProviderKind.SERPAPI,
  ResearchProviderKind.TAVILY,
  ResearchProviderKind.OLLAMA_WEB,
  ResearchProviderKind.SEARXNG,
];

export const RESEARCH_PROVIDER_DEFAULT_BASE_URLS: Record<ResearchProviderKind, string> = {
  [ResearchProviderKind.EXA]: 'https://api.exa.ai',
  [ResearchProviderKind.FIRECRAWL]: 'https://api.firecrawl.dev',
  [ResearchProviderKind.BRAVE]: 'https://api.search.brave.com',
  [ResearchProviderKind.SERPAPI]: 'https://serpapi.com',
  [ResearchProviderKind.TAVILY]: 'https://api.tavily.com',
  [ResearchProviderKind.OLLAMA_WEB]: 'https://ollama.com',
  [ResearchProviderKind.SEARXNG]: 'https://searx.example.com',
  [ResearchProviderKind.GENERIC_HTTP]: '',
};

export const RESEARCH_PROVIDER_LABELS: Record<ResearchProviderKind, string> = {
  [ResearchProviderKind.EXA]: 'Exa',
  [ResearchProviderKind.FIRECRAWL]: 'Firecrawl',
  [ResearchProviderKind.BRAVE]: 'Brave',
  [ResearchProviderKind.SERPAPI]: 'Google / SerpAPI',
  [ResearchProviderKind.TAVILY]: 'Tavily',
  [ResearchProviderKind.OLLAMA_WEB]: 'Ollama Web',
  [ResearchProviderKind.SEARXNG]: 'SearXNG',
  [ResearchProviderKind.GENERIC_HTTP]: 'Generic HTTP',
};

export const INITIAL_RESEARCH_PROVIDER_FORM = {
  kind: ResearchProviderKind.EXA,
  name: '',
  baseUrl: RESEARCH_PROVIDER_DEFAULT_BASE_URLS[ResearchProviderKind.EXA],
  apiKey: '',
};

/** Fetch tier kind (research-service `FetchStrategyKind`) -> i18n key of its display name. */
export const FETCH_STRATEGY_KEYS: Record<string, string> = {
  OFFICIAL_API: 'narration.strategyOfficialApi',
  HTTP_PLAIN: 'narration.strategyHttpPlain',
  HTTP_TLS_IMPERSONATE: 'narration.strategyTlsImpersonate',
  HEADLESS_BROWSER: 'narration.strategyHeadlessBrowser',
  CRAWL4AI: 'narration.strategyCrawl4ai',
  FLARESOLVERR: 'narration.strategyFlaresolverr',
  FIRECRAWL: 'narration.strategyFirecrawl',
  READER_PROXY: 'narration.strategyReaderProxy',
  ARCHIVE_SNAPSHOT: 'narration.strategyArchiveSnapshot',
};
