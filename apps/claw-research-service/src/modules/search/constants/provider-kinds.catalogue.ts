import {
  BRAVE_LLM_CONTEXT_CONFIG_KEY,
  BRAVE_SEARCH_API_DEFAULT_BASE,
  EXA_API_DEFAULT_BASE,
  FIRECRAWL_API_DEFAULT_BASE,
  OLLAMA_WEB_SEARCH_DEFAULT_BASE,
  SERPAPI_DEFAULT_BASE,
  TAVILY_API_DEFAULT_BASE,
} from '../../../common/constants/search.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import type {
  ProviderConfigField,
  ProviderKindEntry,
} from '../types/provider-kind-catalogue.types';

/** The range of a row's own ranking score (`publicConfig.score`, `publicConfig.fetchExtractScore`). */
// invariant(db-column): the same 0-1000 scale as the SearchProvider `priority` column and its DTO bound.
export const PROVIDER_SCORE_MIN = 0;
// invariant(db-column): the upper end of that same 0-1000 scale.
export const PROVIDER_SCORE_MAX = 1000;
/** The `publicConfig` keys of those two ranking overrides. */
export const PROVIDER_SCORE_CONFIG_KEY = 'score';
export const PROVIDER_FETCH_EXTRACT_SCORE_CONFIG_KEY = 'fetchExtractScore';

/** Every kind accepts this: whether it may answer expansion queries (overrides the kind's cost rule). */
const EXPANSION_FIELD: ProviderConfigField = { key: 'expansion', type: 'boolean' };
/** Every kind accepts these two ranking overrides; absent, the kind's default below applies (rule 76). */
const SCORE_FIELDS: readonly ProviderConfigField[] = [
  {
    key: PROVIDER_SCORE_CONFIG_KEY,
    type: 'integer',
    min: PROVIDER_SCORE_MIN,
    max: PROVIDER_SCORE_MAX,
  },
  {
    key: PROVIDER_FETCH_EXTRACT_SCORE_CONFIG_KEY,
    type: 'integer',
    min: PROVIDER_SCORE_MIN,
    max: PROVIDER_SCORE_MAX,
  },
];
const COMMON_FIELDS: readonly ProviderConfigField[] = [EXPANSION_FIELD, ...SCORE_FIELDS];

/**
 * The provider kinds this build knows: label, default address, key rule, accepted `publicConfig` fields and the
 * ranking defaults (the values the old `DEFAULT_PROVIDER_SCORES` / `FETCH_EXTRACT_PROVIDER_SCORES` maps held; a
 * kind with no entry there scored 10). The admin screen reads this through the kinds route; it keeps no list.
 */
export const PROVIDER_KIND_CATALOGUE: readonly ProviderKindEntry[] = [
  {
    kind: SearchProviderKind.EXA,
    label: 'Exa',
    brand: 'Exa',
    defaultBaseUrl: EXA_API_DEFAULT_BASE,
    key: 'REQUIRED',
    purpose: 'SEARCH',
    defaultScore: 100,
    fetchExtractScore: 90,
    fields: COMMON_FIELDS,
  },
  {
    kind: SearchProviderKind.FIRECRAWL,
    label: 'Firecrawl',
    brand: 'Firecrawl',
    defaultBaseUrl: FIRECRAWL_API_DEFAULT_BASE,
    key: 'REQUIRED',
    purpose: 'SEARCH',
    defaultScore: 65,
    fetchExtractScore: 100,
    fields: COMMON_FIELDS,
  },
  {
    kind: SearchProviderKind.BRAVE,
    label: 'Brave',
    brand: 'Brave',
    defaultBaseUrl: BRAVE_SEARCH_API_DEFAULT_BASE,
    key: 'REQUIRED',
    purpose: 'SEARCH',
    defaultScore: 90,
    fetchExtractScore: 80,
    fields: [...COMMON_FIELDS, { key: BRAVE_LLM_CONTEXT_CONFIG_KEY, type: 'boolean' }],
  },
  {
    kind: SearchProviderKind.SERPAPI,
    label: 'Google / SerpAPI',
    brand: 'SerpApi',
    defaultBaseUrl: SERPAPI_DEFAULT_BASE,
    key: 'REQUIRED',
    purpose: 'SEARCH',
    defaultScore: 70,
    fetchExtractScore: 60,
    fields: [
      ...COMMON_FIELDS,
      { key: 'googleMaxQueriesPerRun', type: 'integer', min: 0, max: 20 },
      { key: 'googleMaxPages', type: 'integer', min: 1, max: 10 },
    ],
  },
  {
    kind: SearchProviderKind.TAVILY,
    label: 'Tavily',
    brand: 'Tavily',
    defaultBaseUrl: TAVILY_API_DEFAULT_BASE,
    key: 'REQUIRED',
    purpose: 'SEARCH',
    defaultScore: 80,
    fetchExtractScore: 70,
    fields: COMMON_FIELDS,
  },
  {
    kind: SearchProviderKind.OLLAMA_WEB,
    label: 'Ollama Web',
    brand: 'Ollama',
    defaultBaseUrl: OLLAMA_WEB_SEARCH_DEFAULT_BASE,
    key: 'OPTIONAL',
    purpose: 'SEARCH',
    defaultScore: 50,
    fetchExtractScore: 40,
    fields: COMMON_FIELDS,
  },
  {
    kind: SearchProviderKind.SEARXNG,
    label: 'SearXNG',
    brand: 'SearXNG',
    defaultBaseUrl: 'https://searx.example.com',
    key: 'OPTIONAL',
    purpose: 'SEARCH',
    defaultScore: 60,
    fetchExtractScore: 50,
    fields: COMMON_FIELDS,
  },
  {
    kind: SearchProviderKind.GENERIC_HTTP,
    label: 'Generic HTTP',
    brand: 'HTTP',
    defaultBaseUrl: '',
    key: 'OPTIONAL',
    purpose: 'SEARCH',
    defaultScore: 10,
    fetchExtractScore: 10,
    // The request/response mapping a custom provider is driven by (checked by the generic adapter's schema).
    fields: [
      ...COMMON_FIELDS,
      { key: 'mapping', type: 'object' },
      // A mapped read of public content (ADR-309): a row with a `read` block is job-only, never asked by chat.
      { key: 'read', type: 'object' },
    ],
  },
  {
    kind: SearchProviderKind.ACTOR_RUN,
    label: 'Actor run',
    brand: 'Actor',
    defaultBaseUrl: 'https://api.apify.com',
    key: 'REQUIRED',
    purpose: 'PLATFORM_READ',
    defaultScore: 10,
    fetchExtractScore: 10,
    // A paid run of a public-content actor, for Deep research jobs only (ADR-309): the actor block and the read block.
    fields: [
      { key: 'actor', type: 'object' },
      { key: 'read', type: 'object' },
    ],
  },
];

/** A kind with no catalogue entry ranks here (the old `scoreMap.get(kind) ?? 10`). */
export const UNKNOWN_KIND_SCORE = 10;
