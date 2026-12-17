import type { SerpApiEngineSpec } from '../../modules/search/types/serpapi-engine.types';

/** The engine a SerpApi row uses when its public config names none: today's behaviour. */
export const SERPAPI_DEFAULT_ENGINE = 'google';

const none = { style: 'NONE', param: '', firstValue: 0 } as const;

/**
 * The engines a SerpApi row may use, each from SerpApi's public documentation (no live call was made: the
 * account has no searches left). Anything not listed is refused on save and at use.
 */
export const SERPAPI_ENGINES: ReadonlyMap<string, SerpApiEngineSpec> = new Map<
  string,
  SerpApiEngineSpec
>([
  [
    SERPAPI_DEFAULT_ENGINE,
    {
      queryParam: 'q',
      resultsKey: 'organic_results',
      snippetKey: 'snippet',
      dateKey: 'date',
      count: { param: 'num', max: null },
      paging: { style: 'OFFSET', param: 'start', firstValue: 0 },
      countryParam: 'gl',
      languageParam: 'hl',
      languageAliases: true,
      googleExtras: true,
    },
  ],
  [
    'google_scholar',
    {
      queryParam: 'q',
      resultsKey: 'organic_results',
      snippetKey: 'snippet',
      dateKey: null,
      count: { param: 'num', max: 20 },
      paging: { style: 'OFFSET', param: 'start', firstValue: 0 },
      countryParam: null,
      languageParam: 'hl',
      languageAliases: true,
      googleExtras: false,
    },
  ],
  [
    'bing',
    {
      queryParam: 'q',
      resultsKey: 'organic_results',
      snippetKey: 'snippet',
      dateKey: null,
      count: null,
      // `first` is the 1-based offset of the first organic result.
      paging: { style: 'OFFSET', param: 'first', firstValue: 1 },
      countryParam: 'cc',
      languageParam: null,
      languageAliases: false,
      googleExtras: false,
    },
  ],
  [
    'yandex',
    {
      queryParam: 'text',
      resultsKey: 'organic_results',
      snippetKey: 'snippet',
      dateKey: null,
      count: null,
      // `p` is a page number counted from 0. Its `lr` is a region id, not a country code, and `lang` takes
      // Yandex's own list, so neither is sent.
      paging: { style: 'PAGE', param: 'p', firstValue: 0 },
      countryParam: null,
      languageParam: null,
      languageAliases: false,
      googleExtras: false,
    },
  ],
  [
    'naver',
    {
      queryParam: 'query',
      resultsKey: 'web_results',
      snippetKey: 'snippet',
      dateKey: null,
      count: null,
      paging: { style: 'PAGE', param: 'page', firstValue: 1 },
      countryParam: null,
      languageParam: null,
      languageAliases: false,
      googleExtras: false,
    },
  ],
  [
    'baidu',
    {
      queryParam: 'q',
      resultsKey: 'organic_results',
      snippetKey: 'snippet',
      dateKey: null,
      count: { param: 'rn', max: 50 },
      paging: { style: 'OFFSET', param: 'pn', firstValue: 0 },
      countryParam: null,
      languageParam: null,
      languageAliases: false,
      googleExtras: false,
    },
  ],
  [
    'youtube',
    {
      queryParam: 'search_query',
      resultsKey: 'video_results',
      snippetKey: 'description',
      dateKey: 'published_date',
      count: null,
      paging: none,
      countryParam: 'gl',
      languageParam: 'hl',
      languageAliases: false,
      googleExtras: false,
    },
  ],
  [
    'pinterest',
    {
      queryParam: 'q',
      resultsKey: 'pins',
      snippetKey: 'description',
      dateKey: null,
      count: null,
      paging: none,
      countryParam: null,
      languageParam: null,
      languageAliases: false,
      googleExtras: false,
    },
  ],
]);

/** `publicConfig.queryParam`: a plain parameter name, never one the adapter itself owns. */
export const SERPAPI_QUERY_PARAM_PATTERN = /^[a-z][a-z0-9_]{0,31}$/u;
export const SERPAPI_RESERVED_PARAMS: ReadonlySet<string> = new Set([
  'engine',
  'api_key',
  'output',
  'num',
  'start',
  'hl',
  'gl',
  'first',
  'page',
  'pn',
  'rn',
  'p',
  'cc',
]);
