import { PLATFORM_READ_ROW_SEEDS } from '../../vendor-read/templates/platform-read-templates';
import type { SearchProviderSeedRow } from '../types/search-provider-template.types';

/**
 * Provider rows made for the templates, switched OFF and without a key. The seed adds only a name that is
 * missing and never touches a row that exists. The default plan (`defaultOn`) is Google, Bing and Brave
 * through Serpent: it is switched on only when an administrator enters the vendor key and asks for it.
 */
export const SEARCH_PROVIDER_ROW_SEEDS: readonly SearchProviderSeedRow[] = [
  {
    name: 'Serpent Google',
    templateSlug: 'serpent-web',
    engineId: 'google',
    defaultOn: true,
    description: 'Google results through Serpent.',
  },
  {
    name: 'Serpent Bing',
    templateSlug: 'serpent-web',
    engineId: 'bing',
    defaultOn: true,
    description: 'Bing results through Serpent.',
  },
  {
    name: 'Serpent Brave',
    templateSlug: 'serpent-web',
    engineId: 'brave',
    defaultOn: true,
    description: 'Brave results through Serpent.',
  },
  {
    name: 'Serpent DuckDuckGo',
    templateSlug: 'serpent-web',
    engineId: 'ddg',
    defaultOn: false,
    description: 'DuckDuckGo results through Serpent.',
  },
  {
    name: 'Serpent Yahoo',
    templateSlug: 'serpent-web',
    engineId: 'yahoo',
    defaultOn: false,
    description: 'Yahoo results through Serpent.',
  },
  {
    name: 'Serpent News',
    templateSlug: 'serpent-news',
    defaultOn: false,
    description: 'News search through Serpent.',
  },
  {
    name: 'Serpent Video',
    templateSlug: 'serpent-video',
    defaultOn: false,
    description: 'Video search through Serpent.',
  },
  {
    name: 'SerpAPI Yandex',
    templateSlug: 'serpapi',
    engineId: 'yandex',
    defaultOn: false,
    description: 'Yandex results through SerpAPI.',
  },
  {
    name: 'SerpAPI Naver',
    templateSlug: 'serpapi',
    engineId: 'naver',
    defaultOn: false,
    description: 'Naver results through SerpAPI.',
  },
  {
    name: 'SerpAPI Baidu',
    templateSlug: 'serpapi',
    engineId: 'baidu',
    defaultOn: false,
    description: 'Baidu results through SerpAPI.',
  },
  {
    name: 'SerpAPI Google Scholar',
    templateSlug: 'serpapi',
    engineId: 'google_scholar',
    defaultOn: false,
    description: 'Google Scholar through SerpAPI.',
  },
  {
    name: 'SerpAPI YouTube',
    templateSlug: 'serpapi',
    engineId: 'youtube',
    defaultOn: false,
    description: 'YouTube search through SerpAPI.',
  },
  {
    name: 'SerpAPI Pinterest',
    templateSlug: 'serpapi',
    engineId: 'pinterest',
    defaultOn: false,
    description: 'Pinterest pins through SerpAPI.',
  },
  {
    name: 'Brave Search API',
    templateSlug: 'brave-search-api',
    defaultOn: false,
    description: "Brave's official search API.",
  },
  {
    name: 'Serper Google',
    templateSlug: 'serper',
    defaultOn: false,
    description: 'Google results through Serper.',
  },
  {
    name: 'Mojeek',
    templateSlug: 'mojeek',
    defaultOn: false,
    description: 'Mojeek independent index.',
  },
  {
    name: 'DataForSEO Google',
    templateSlug: 'dataforseo',
    defaultOn: false,
    description: 'Google results through DataForSEO.',
  },
];

/** What the seeder writes: the search rows, then the paid platform-read rows (all OFF, no key). */
export const SEEDED_PROVIDER_ROWS: readonly SearchProviderSeedRow[] = [
  ...SEARCH_PROVIDER_ROW_SEEDS,
  ...PLATFORM_READ_ROW_SEEDS,
];
