import { type Mock, vi } from 'vitest';

import { BraveAdapter } from '../brave.adapter';
import { ExaAdapter } from '../exa.adapter';
import { FirecrawlAdapter } from '../firecrawl.adapter';
import { OllamaWebSearchAdapter } from '../ollama-web.adapter';
import { SearxngAdapter } from '../searxng.adapter';
import { SerpApiAdapter } from '../serpapi.adapter';
import { TavilyAdapter } from '../tavily.adapter';
import type { SearchAdapter } from '../search-adapter.interface';
import type { SearchAdapterContext, SearchRequest } from '../../types/search.types';
import { jsonReply } from './support/provider-reply';

/**
 * The seven coded adapters send byte-identical requests (slice sp-generic-adapter, no-change proof of
 * PLAN 13.4.3 item 6). Each case pins what one search and one health check put on the wire: method, URL,
 * the header NAMES with their values and the body, with the key's value replaced by `<KEY>`. Adding the
 * generic adapter, a new provider kind or a setting must never move one of these. A change to an adapter
 * that is meant to change its request edits its line here in the same commit, and says why.
 */

const KEY = 'pin-test-credential';
const REQUEST: SearchRequest = {
  query: 'eu ai act',
  maxResults: 7,
  filters: { country: 'de', language: 'de' },
};

type Wire = { method: string; url: string; headers: Record<string, string>; body: string | null };

type PinCase = {
  name: string;
  build: () => SearchAdapter;
  baseUrl: string;
  extra?: Partial<SearchAdapterContext>;
  search: Wire;
  health: Wire;
};

const CASES: PinCase[] = [
  {
    name: 'Tavily',
    build: () => new TavilyAdapter(),
    baseUrl: 'https://tavily.example',
    search: {
      method: 'POST',
      url: 'https://tavily.example/search',
      headers: { 'Content-Type': 'application/json' },
      body: '{"api_key":"<KEY>","query":"eu ai act","max_results":7,"search_depth":"basic","include_answer":false,"include_domains":[],"exclude_domains":[]}',
    },
    health: {
      method: 'POST',
      url: 'https://tavily.example/search',
      headers: { 'Content-Type': 'application/json' },
      body: '{"api_key":"<KEY>","query":"ping","max_results":1}',
    },
  },
  {
    name: 'Ollama Web',
    build: () => new OllamaWebSearchAdapter(),
    baseUrl: 'https://ollama.example',
    search: {
      method: 'POST',
      url: 'https://ollama.example/api/web_search',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer <KEY>' },
      body: '{"query":"eu ai act","max_results":7}',
    },
    health: {
      method: 'POST',
      url: 'https://ollama.example/api/web_search',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer <KEY>' },
      body: '{"query":"ping","max_results":1}',
    },
  },
  {
    name: 'SearXNG',
    build: () => new SearxngAdapter(),
    baseUrl: 'https://searx.example',
    search: {
      method: 'GET',
      url: 'https://searx.example/search?q=eu+ai+act&format=json&language=de',
      headers: { Accept: 'application/json' },
      body: null,
    },
    health: {
      method: 'GET',
      url: 'https://searx.example/search?q=ping&format=json',
      headers: { Accept: 'application/json' },
      body: null,
    },
  },
  {
    name: 'Exa',
    build: () => new ExaAdapter(),
    baseUrl: 'https://exa.example',
    search: {
      method: 'POST',
      url: 'https://exa.example/search',
      headers: { 'Content-Type': 'application/json', 'x-api-key': '<KEY>' },
      body: '{"query":"eu ai act","numResults":7,"type":"auto","contents":{"text":{"maxCharacters":4000},"summary":true,"highlights":{"maxCharacters":1200}}}',
    },
    health: {
      method: 'POST',
      url: 'https://exa.example/search',
      headers: { 'Content-Type': 'application/json', 'x-api-key': '<KEY>' },
      body: '{"query":"ping","numResults":1}',
    },
  },
  {
    name: 'Firecrawl',
    build: () => new FirecrawlAdapter(),
    baseUrl: 'https://firecrawl.example',
    search: {
      method: 'POST',
      url: 'https://firecrawl.example/v2/search',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer <KEY>' },
      body: '{"query":"eu ai act","limit":7,"scrapeOptions":{"formats":["markdown"]}}',
    },
    health: {
      method: 'POST',
      url: 'https://firecrawl.example/v2/search',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer <KEY>' },
      body: '{"query":"ping","limit":1}',
    },
  },
  {
    name: 'Brave',
    build: () => new BraveAdapter(),
    baseUrl: 'https://brave.example',
    search: {
      method: 'GET',
      url: 'https://brave.example/res/v1/llm/context?q=eu+ai+act&count=7&maximum_number_of_urls=7&maximum_number_of_tokens=16384&maximum_number_of_tokens_per_url=4096&search_lang=en&country=de',
      headers: { Accept: 'application/json', 'X-Subscription-Token': '<KEY>' },
      body: null,
    },
    health: {
      method: 'GET',
      url: 'https://brave.example/res/v1/llm/context?q=ping&count=1&maximum_number_of_urls=1&maximum_number_of_tokens=1024&maximum_number_of_tokens_per_url=512&search_lang=en&country=us',
      headers: { Accept: 'application/json', 'X-Subscription-Token': '<KEY>' },
      body: null,
    },
  },
  {
    name: 'SerpApi',
    build: () => new SerpApiAdapter(),
    baseUrl: 'https://serpapi.example',
    search: {
      method: 'GET',
      url: 'https://serpapi.example/search.json?engine=google&q=eu+ai+act&num=7&api_key=<KEY>&hl=de&gl=de',
      headers: {},
      body: null,
    },
    health: {
      method: 'GET',
      url: 'https://serpapi.example/search.json?engine=google&q=ping&num=1&api_key=<KEY>',
      headers: {},
      body: null,
    },
  },
];

function context(testCase: PinCase): SearchAdapterContext {
  return {
    baseUrl: testCase.baseUrl,
    credentials: { apiKey: KEY },
    publicConfig: {},
    timeoutMs: 1_000,
    ...testCase.extra,
  };
}

/** What the first fetch call put on the wire, the key's value hidden. */
function firstWire(fetchMock: Mock): Wire {
  const [target, init] = fetchMock.mock.calls[0] as [URL | string, RequestInit | undefined];
  const hide = (text: string): string =>
    text.split(KEY).join('<KEY>').split(encodeURIComponent(KEY)).join('<KEY>');
  const headers = Object.fromEntries(
    Object.entries((init?.headers ?? {}) as Record<string, string>).map(([name, value]) => [
      name,
      hide(String(value)),
    ]),
  );
  return {
    method: init?.method ?? 'GET',
    url: hide(String(target)),
    headers,
    body: typeof init?.body === 'string' ? hide(init.body) : null,
  };
}

describe('the seven coded search adapters keep their request bytes', () => {
  let fetchMock: Mock;

  beforeEach(() => {
    fetchMock = vi.fn().mockImplementation(() => Promise.resolve(jsonReply({})));
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(CASES)('$name search request', async (testCase) => {
    await testCase
      .build()
      .search(REQUEST, context(testCase))
      .catch(() => {});
    expect(firstWire(fetchMock)).toEqual(testCase.search);
  });

  it.each(CASES)('$name health request', async (testCase) => {
    await testCase.build().healthCheck(context(testCase));
    expect(firstWire(fetchMock)).toEqual(testCase.health);
  });
});
