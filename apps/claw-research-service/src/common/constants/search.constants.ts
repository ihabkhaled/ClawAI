import { SearchProviderKind } from '../enums/search-provider-kind.enum';

export const SEARCH_DEFAULT_MAX_RESULTS = 10;
export const SEARCH_MIN_QUERY_LENGTH = 2;
export const SEARCH_MAX_QUERY_LENGTH = 500;
export const SEARCH_MAX_MAX_RESULTS = 25;
export const SEARCH_DEFAULT_TIMEOUT_MS = 15_000;
export const HEALTH_CHECK_TIMEOUT_MS = 5_000;
/** What a provider's HTTP 200 that carries an error is reported as; none of its text is repeated. */
export const PROVIDER_REPLY_ERROR = 'search failed: the answer was an error';
/** invariant(vendor-contract): how SerpAPI words a search that worked and matched nothing ("Bing hasn't returned any results for this query."). */
export const SERPAPI_NO_RESULTS_PATTERN = /returned any results/iu;
/** After the provider's name when its answer does not have the expected shape. */
export const PROVIDER_REPLY_UNREADABLE = 'search failed: the answer could not be read';

/** The most of a provider's answer that is read; a longer one is refused. */
export const SEARCH_REPLY_MAX_BYTES = 8 * 1024 * 1024;

/** Tavily Search API. */
export const TAVILY_API_DEFAULT_BASE = 'https://api.tavily.com';
export const TAVILY_SEARCH_PATH = '/search';
/** Ollama Web Search API (matches the standalone `webSearch` endpoint). */
export const OLLAMA_WEB_SEARCH_DEFAULT_BASE = 'https://ollama.com';
export const OLLAMA_WEB_SEARCH_PATH = '/api/web_search';
/** A keyless Ollama web provider borrows the Ollama connector's key, for this host only. */
export const OLLAMA_CLOUD_HOSTNAME = 'ollama.com';
export const OLLAMA_CONNECTOR_CONFIG_PATH = '/api/v1/internal/connectors/config?provider=OLLAMA';
export const OLLAMA_CONNECTOR_KEY_CACHE_MS = 60_000;
export const OLLAMA_CONNECTOR_KEY_TIMEOUT_MS = 3_000;
/** SearXNG JSON endpoint shape. */
export const SEARXNG_SEARCH_PATH = '/search';
/** Exa Search API. */
export const EXA_API_DEFAULT_BASE = 'https://api.exa.ai';
export const EXA_SEARCH_PATH = '/search';
/** Firecrawl Search API. */
export const FIRECRAWL_API_DEFAULT_BASE = 'https://api.firecrawl.dev';
export const FIRECRAWL_SEARCH_PATH = '/v2/search';
/** Brave Search API. */
export const BRAVE_SEARCH_API_DEFAULT_BASE = 'https://api.search.brave.com';
export const BRAVE_SEARCH_PATH = '/res/v1/web/search';
/** Brave LLM Context: the same index, but each hit carries passages of the page itself (same plan, same price). */
export const BRAVE_LLM_CONTEXT_PATH = '/res/v1/llm/context';
/** The `publicConfig` flag of a Brave row: `false` keeps the old web search (titles and short descriptions). */
export const BRAVE_LLM_CONTEXT_CONFIG_KEY = 'llmContext';
/** invariant(provider-limit): the smallest whole-search budget Brave's LLM Context accepts, so a connection test stays small. */
export const BRAVE_CONTEXT_HEALTH_MAX_TOKENS = 1_024;
/** invariant(provider-limit): the smallest per-result budget Brave's LLM Context accepts. */
export const BRAVE_CONTEXT_HEALTH_MAX_TOKENS_PER_URL = 512;
/** invariant(wire): the start of a hit's passages kept as its snippet; the whole text travels as `pageText`. */
export const BRAVE_CONTEXT_SNIPPET_MAX_CHARS = 1_200;
/** The entries of a source's `age` array: its ISO date or date-time, and its "N days ago" wording. */
export const BRAVE_SOURCE_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(?:$|T)/u;
export const BRAVE_SOURCE_AGE_SUFFIX = ' ago';
/** Brave's `country` when the caller names no country Brave lists. */
export const BRAVE_DEFAULT_COUNTRY = 'us';
/**
 * The countries Brave's web search accepts for `country`, in lower case: the 36 codes of the `country`
 * enum in Brave's own MCP server (brave-search-mcp-server, `src/tools/web/params.ts`, read 2026-11-29;
 * Brave's API page names no list). Greece and Egypt are not in it. Another two-letter code keeps `us`,
 * so a country Brave does not serve can never turn a search into an error.
 */
export const BRAVE_SEARCH_COUNTRIES: ReadonlySet<string> = new Set([
  'ar',
  'at',
  'au',
  'be',
  'br',
  'ca',
  'ch',
  'cl',
  'cn',
  'de',
  'dk',
  'es',
  'fi',
  'fr',
  'gb',
  'hk',
  'id',
  'in',
  'it',
  'jp',
  'kr',
  'mx',
  'my',
  'nl',
  'no',
  'nz',
  'ph',
  'pl',
  'pt',
  'ru',
  'sa',
  'se',
  'tr',
  'tw',
  'us',
  'za',
]);
/** The Redis counter of SerpAPI searches sent in one UTC day (the date is appended). */
export const SERPAPI_DAILY_KEY_PREFIX = 'research:serpapi:calls:';
/** The same counter for every other paid search vendor: the vendor and the date are appended. */
export const SEARCH_DAILY_KEY_PREFIX = 'research:search:calls:';
// invariant(unit): two days in seconds; a counter only has to outlive its own day.
export const SEARCH_DAILY_KEY_TTL_SECONDS = 172_800;
/** SerpApi Google Search API. */
export const SERPAPI_DEFAULT_BASE = 'https://serpapi.com';
export const SERPAPI_SEARCH_PATH = '/search.json';
/** Organic results one SerpApi Google page holds (Google no longer honours `num` above this). */
export const SERPAPI_RESULTS_PER_PAGE = 10;
/** Google `gl` (and Brave `country`): an ISO 3166-1 alpha-2 country code in lower case. */
export const SERPAPI_COUNTRY_PATTERN = /^[a-z]{2}$/u;
/**
 * ISO 639 base codes SerpApi's `hl` does not list under that name. Google's own codes: Chinese needs a variant,
 * Hebrew is `iw`. Every other code is passed as given.
 */
export const SERPAPI_HL_ALIASES: ReadonlyMap<string, string> = new Map<string, string>([
  ['zh', 'zh-cn'],
  ['he', 'iw'],
]);
/** The provider kind Google reaches research through (a string, so it compares with the Prisma row kind). */
export const GOOGLE_PROVIDER_KIND: string = SearchProviderKind.SERPAPI;
/** The `publicConfig` key that names a SERPAPI row's engine (missing = Google, `SERPAPI_DEFAULT_ENGINE`). */
export const SERPAPI_ENGINE_CONFIG_KEY = 'engine';

/**
 * Longest INTENT a research run will accept.
 *
 * Separate from `SEARCH_MAX_QUERY_LENGTH`, and the distinction is the point. A
 * search query is what reaches the provider and 500 characters is a real limit
 * there. An intent is the user's prompt, which is routinely longer — and a
 * prompt of 1,200 characters used to 400 the whole run, so `runResearch`
 * returned null, no transcript was produced, no warning was raised, and the
 * model was told nothing about the web at all. **Research was silently disabled
 * by writing a long message.**
 *
 * The intent is now accepted whole (URLs are detected from all of it) and only
 * the derived search query is clamped, with a warning.
 */
export const RESEARCH_MAX_INTENT_LENGTH = 8_000;

// AUTO search runs EVERY enabled + ACTIVE provider in parallel and waits for all of them to settle (ADR-210). Each
// provider is bound by its own `timeoutMs`, never by more than `research.search.autoCeilingMs` (registry, 20 s).

/**
 * The most results one request may ask each provider for; a provider that documents a lower maximum is asked for
 * that, however many the run wants. A kind absent here has no limit below the 25 of `SEARCH_MAX_MAX_RESULTS`.
 * invariant(provider-limit): Ollama web search `max_results` tops out at 10, a Google page holds 10 organic rows,
 * Brave `count` and Tavily `max_results` accept 20.
 */
export const PROVIDER_RESULTS_CEILING: ReadonlyMap<string, number> = new Map<string, number>([
  [SearchProviderKind.OLLAMA_WEB, 10],
  [SearchProviderKind.SERPAPI, 10],
  [SearchProviderKind.BRAVE, 20],
  [SearchProviderKind.TAVILY, 20],
]);

/** The provider kinds that may answer a limited number of expansion queries a run, paid (`research.search.paidExpansionMaxPerRun`). */
export const SEARCH_PAID_EXPANSION_PROVIDER_KINDS: ReadonlySet<string> = new Set<string>([
  SearchProviderKind.EXA,
  SearchProviderKind.FIRECRAWL,
]);

/**
 * The most page text kept from one provider hit (Firecrawl markdown; Exa asks for less by its own setting).
 * invariant(wire): the search answer is cached in Redis and returned whole; the stored excerpt cap is the same size.
 */
export const PROVIDER_PAGE_TEXT_MAX_CHARS = 12_000;
/** The most characters of one SerpApi answer-box or related-question row kept as a snippet. */
export const SERPAPI_EXTRA_ROW_MAX_CHARS = 1_200;

/** Rank smoothing K in `(K+1)/(K+rank)`: rank 1 scores 1, rank 10 about 0.55. */
export const SEARCH_RANK_SMOOTHING = 10;
/** Score added per additional provider that returned the same page. */
export const SEARCH_AGREEMENT_BONUS = 0.05;

/** Consecutive failures before a provider's breaker opens (per process). */
export const SEARCH_BREAKER_FAILURE_THRESHOLD = 3;
/** How long an open breaker skips a provider before one probe is allowed. */
export const SEARCH_BREAKER_COOLDOWN_MS = 30_000;
/**
 * The cool-down after a quota refusal: HTTP 402 (the account is out of credit), or HTTP 429 again
 * on the retry after a short cool-down (a rate limit clears in 30 s, a spent account does not).
 */
export const SEARCH_BREAKER_QUOTA_COOLDOWN_MS = 900_000;
export const SEARCH_PAYMENT_REQUIRED_STATUS = 402;
export const SEARCH_TOO_MANY_REQUESTS_STATUS = 429;
/** Upper bound on providers tracked by the breaker map. */
export const SEARCH_BREAKER_MAX_TRACKED = 200;
/** Redis key of an open breaker, shared across restarts and replicas: value = openedAt epoch ms. */
export const SEARCH_BREAKER_KEY_PREFIX = 'research:breaker:';
/** Redis key prefix of a cached merged search answer (research engine B2). */
export const SEARCH_CACHE_KEY_PREFIX = 'research:search:v1:';
/** How long a merged search answer is served from Redis. */
export const SEARCH_CACHE_TTL_SECONDS = 600;
/**
 * Longest a Redis command may take on the search path. The client queues
 * commands while disconnected (`maxRetriesPerRequest: null`), so an unbounded
 * await would hang the search; past this it is a miss.
 */
export const SEARCH_REDIS_TIMEOUT_MS = 250;
/**
 * Provider kinds that run EXPANSION queries by default (cost rule: no new paid
 * search spend). `publicConfig.expansion` (boolean) overrides per provider.
 */
export const SEARCH_EXPANSION_PROVIDER_KINDS: ReadonlySet<string> = new Set<string>([
  SearchProviderKind.OLLAMA_WEB,
  SearchProviderKind.SEARXNG,
]);
/** The `publicConfig` key that overrides `SEARCH_EXPANSION_PROVIDER_KINDS`. */
export const SEARCH_EXPANSION_CONFIG_KEY = 'expansion';
