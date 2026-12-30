import { SEARCH_DEFAULT_TIMEOUT_MS } from '../../../common/constants/search.constants';
import { SearchProviderPurpose } from '../../../generated/prisma';
import { PLATFORM_READ_TEMPLATE_SEEDS } from '../../vendor-read/templates/platform-read-templates';
import type {
  SearchProviderTemplateSeed,
  SerpentMapping,
  TemplateEngine,
} from '../types/search-provider-template.types';

// The ready provider set-ups an administrator picks from. Every value is data about a vendor's public API
// (path, parameter names, reply shape) read from the vendor's own documentation; none is a secret and none is
// a business tunable: the numbers here are per-row fields the admin can change (timeout, priority, cost, paging).

const ERRORS = { outOfCredit: [402], rateLimited: [429], retryable: [502, 503, 504] };
const SERPENT_BASE = 'https://apiserpent.com';
const VERIFY_NOTE = ' Press Test after saving: it proves the key and the reply shape.';

const engine = (id: string, label: string, overlay: Record<string, unknown>): TemplateEngine => ({
  id,
  label,
  overlay,
});

/** A Serpent engine: only the fixed `engine` parameter of the mapping changes. */
const serpentEngine = (id: string, label: string, value: string): TemplateEngine =>
  engine(id, label, { mapping: { request: { fixed: { engine: value } } } });

const serpentMapping = (
  path: string,
  itemsPath: string,
  snippet: string,
  date?: string,
): SerpentMapping => ({
  version: 1,
  request: {
    method: 'GET',
    path,
    queryParam: 'q',
    countParam: 'num',
    countMax: 100,
    countryParam: 'country',
    languageParam: 'language',
    freshnessParam: 'freshness',
  },
  auth: { in: 'HEADER', name: 'X-API-Key' },
  response: {
    itemsPath,
    fields: {
      title: 'title',
      url: 'url',
      snippet,
      ...(date === undefined ? {} : { publishedAt: date }),
    },
  },
  paging: { style: 'NONE', perPage: 20, maxPages: 1 },
  errors: ERRORS,
  health: { query: 'test' },
});

const serpentWeb = serpentMapping('/api/search', 'results.organic', 'snippet');
const serpentWebPaged = {
  ...serpentWeb,
  request: { ...serpentWeb.request, fixed: { engine: 'google' } },
  // invariant(provider-limit): the pages a template row asks for per search at the start; the row's own `mapping.paging.maxPages` is admin-edited per row, and a vendor bills each page.
  paging: { style: 'PAGES_IN_ONE_CALL', param: 'pages', perPage: 20, maxPages: 3 },
};

/** SerpApi's engines: the engine name and the name of the query parameter that engine reads. */
const serpApiEngine = (id: string, label: string, queryParam: string): TemplateEngine =>
  engine(id, label, { engine: id, queryParam });

const base = {
  purpose: SearchProviderPurpose.SEARCH,
  deepResearchOnly: false,
  timeoutMs: SEARCH_DEFAULT_TIMEOUT_MS,
  defaultPriority: 100,
};

export const SEARCH_PROVIDER_TEMPLATE_SEEDS: readonly SearchProviderTemplateSeed[] = [
  {
    ...base,
    slug: 'serpent-web',
    vendor: 'serpent',
    label: 'Serpent web search',
    description: `Web results from Google, Bing, Brave, DuckDuckGo or Yahoo with one key. Pick the engine; make one row per engine with Duplicate.${VERIFY_NOTE}`,
    kind: 'GENERIC_HTTP',
    baseUrl: SERPENT_BASE,
    config: {
      publicConfig: { mapping: serpentWebPaged },
      engines: [
        serpentEngine('google', 'Google', 'google'),
        serpentEngine('bing', 'Bing', 'bing'),
        serpentEngine('brave', 'Brave', 'brave'),
        serpentEngine('ddg', 'DuckDuckGo', 'ddg'),
        serpentEngine('yahoo', 'Yahoo', 'yahoo'),
      ],
    },
    costMicroUsdPerCall: 600,
    sortOrder: 10,
  },
  {
    ...base,
    slug: 'serpent-news',
    vendor: 'serpent',
    label: 'Serpent news search',
    description: `News articles. The links are news-aggregator redirects that must be resolved before reading.${VERIFY_NOTE}`,
    kind: 'GENERIC_HTTP',
    baseUrl: SERPENT_BASE,
    config: {
      publicConfig: {
        // The live reply is { results: { articles: [...] } } (recorded 2026-12-13); the first template read `articles`.
        mapping: serpentMapping('/api/news', 'results.articles', 'snippet', 'publishedTime'),
      },
    },
    costMicroUsdPerCall: 200,
    sortOrder: 11,
  },
  {
    ...base,
    slug: 'serpent-video',
    vendor: 'serpent',
    label: 'Serpent video search',
    description: `Video results.${VERIFY_NOTE}`,
    kind: 'GENERIC_HTTP',
    baseUrl: SERPENT_BASE,
    config: {
      publicConfig: {
        mapping: serpentMapping('/api/videos', 'results.videos', 'description', 'publishedTime'),
      },
    },
    costMicroUsdPerCall: 100,
    sortOrder: 12,
  },
  {
    ...base,
    slug: 'serpapi',
    vendor: 'serpapi',
    label: 'SerpAPI engines',
    description:
      'Google, Bing, Yandex, Naver, Baidu, Google Scholar, YouTube or Pinterest through SerpAPI. Pick the engine. Best for the engines no cheaper vendor has.',
    kind: 'SERPAPI',
    baseUrl: 'https://serpapi.com',
    config: {
      publicConfig: {},
      engines: [
        serpApiEngine('google', 'Google', 'q'),
        serpApiEngine('bing', 'Bing', 'q'),
        serpApiEngine('yandex', 'Yandex', 'text'),
        serpApiEngine('naver', 'Naver', 'query'),
        serpApiEngine('baidu', 'Baidu', 'q'),
        serpApiEngine('google_scholar', 'Google Scholar', 'q'),
        serpApiEngine('youtube', 'YouTube', 'search_query'),
        serpApiEngine('pinterest', 'Pinterest', 'q'),
      ],
    },
    costMicroUsdPerCall: null,
    sortOrder: 20,
  },
  {
    ...base,
    slug: 'brave-search-api',
    vendor: 'brave',
    label: 'Brave Search API',
    description:
      "Brave's own search index through its official API. Each hit carries passages of the page itself (LLM Context).",
    kind: 'BRAVE',
    baseUrl: 'https://api.search.brave.com',
    config: { publicConfig: {} },
    // The prepaid Search plan, $5 per 1,000 requests (web search and LLM Context alike).
    costMicroUsdPerCall: 5_000,
    sortOrder: 30,
  },
  {
    ...base,
    slug: 'serper',
    vendor: 'serper',
    label: 'Serper (Google results)',
    description: `Google results through Serper. The key goes in the X-API-KEY header. Unverified: the out-of-credit reply code comes from unofficial sources; press Test before relying on it.${VERIFY_NOTE}`,
    kind: 'GENERIC_HTTP',
    baseUrl: 'https://google.serper.dev',
    config: {
      publicConfig: {
        mapping: {
          version: 1,
          request: {
            method: 'POST',
            path: '/search',
            queryParam: 'q',
            countParam: 'num',
            countMax: 100,
            countryParam: 'gl',
            languageParam: 'hl',
          },
          auth: { in: 'HEADER', name: 'X-API-KEY' },
          response: {
            itemsPath: 'organic',
            fields: { title: 'title', url: 'link', snippet: 'snippet', publishedAt: 'date' },
          },
          // invariant(provider-limit): the pages a template row asks for per search at the start; the row's own `mapping.paging.maxPages` is admin-edited per row, and a vendor bills each page.
          paging: { style: 'PAGE', param: 'page', perPage: 20, maxPages: 3, firstPage: 1 },
          errors: { outOfCredit: [400, 402], rateLimited: [429], retryable: [502, 503, 504] },
          health: { query: 'test' },
        },
      },
    },
    costMicroUsdPerCall: null,
    sortOrder: 40,
  },
  {
    ...base,
    slug: 'mojeek',
    vendor: 'mojeek',
    label: 'Mojeek',
    description: `An independent search index. The key goes in the api_key query parameter. Unverified: the first-page offset and the error codes are not documented by the vendor; press Test before relying on it.${VERIFY_NOTE}`,
    kind: 'GENERIC_HTTP',
    baseUrl: 'https://api.mojeek.com',
    config: {
      publicConfig: {
        mapping: {
          version: 1,
          request: {
            method: 'GET',
            path: '/search',
            queryParam: 'q',
            countParam: 't',
            countMax: 20,
            fixed: { fmt: 'json' },
          },
          auth: { in: 'QUERY', name: 'api_key' },
          response: {
            itemsPath: 'response.results',
            fields: { title: 'title', url: 'url', snippet: 'desc', publishedAt: 'date' },
          },
          paging: { style: 'OFFSET', param: 's', perPage: 10, maxPages: 3 },
          errors: ERRORS,
          health: { query: 'test' },
        },
      },
    },
    costMicroUsdPerCall: null,
    sortOrder: 50,
  },
  {
    ...base,
    slug: 'dataforseo',
    vendor: 'dataforseo',
    label: 'DataForSEO (Google results)',
    description: `Google organic results through DataForSEO's live endpoint. It signs in with HTTP Basic: paste the Base64 text of "login:password" as the key. The country is fixed to the United States (location 2840) until you change it in the mapping. Unverified live: the reply path comes from the public documentation; press Test before relying on it.${VERIFY_NOTE}`,
    kind: 'GENERIC_HTTP',
    baseUrl: 'https://api.dataforseo.com',
    config: {
      publicConfig: {
        mapping: {
          version: 1,
          request: {
            method: 'POST',
            path: '/v3/serp/google/organic/live/regular',
            queryParam: 'keyword',
            countParam: 'depth',
            countMax: 100,
            languageParam: 'language_code',
            bodyShape: 'ARRAY',
            fixed: { location_code: 2840 },
          },
          auth: { in: 'HEADER', name: 'Authorization', scheme: 'Basic' },
          response: {
            itemsPath: 'tasks.0.result.0.items',
            fields: { title: 'title', url: 'url', snippet: 'description' },
          },
          paging: { style: 'NONE', perPage: 10, maxPages: 1 },
          // The answer is HTTP 200 and the outcome is the task's own number: 40200 payment required, 40202 rate limit.
          errors: {
            outOfCredit: [402],
            rateLimited: [429],
            retryable: [502, 503, 504],
            bodyCode: { path: 'tasks.0.status_code', outOfCredit: [40200], rateLimited: [40202] },
          },
          health: { query: 'test' },
        },
      },
    },
    costMicroUsdPerCall: null,
    sortOrder: 60,
  },
  {
    ...base,
    slug: 'custom-blank',
    vendor: 'custom',
    label: 'Blank custom provider',
    description:
      'Any search API that answers JSON over https. Give the base URL and fill the mapping in the advanced fields.',
    kind: 'GENERIC_HTTP',
    baseUrl: 'https://api.example.com',
    config: {
      blank: true,
      publicConfig: {
        mapping: {
          version: 1,
          request: { method: 'GET', path: '/search', queryParam: 'q' },
          auth: { in: 'HEADER', name: 'X-API-Key' },
          response: {
            itemsPath: 'results',
            fields: { title: 'title', url: 'url', snippet: 'snippet' },
          },
          paging: { style: 'NONE', perPage: 10, maxPages: 1 },
        },
      },
    },
    costMicroUsdPerCall: null,
    sortOrder: 90,
  },
];

/** What the seeder writes: the search templates, then the paid platform-read ones (ADR-309), one table. */
export const SEEDED_PROVIDER_TEMPLATES: readonly SearchProviderTemplateSeed[] = [
  ...SEARCH_PROVIDER_TEMPLATE_SEEDS,
  ...PLATFORM_READ_TEMPLATE_SEEDS,
];
