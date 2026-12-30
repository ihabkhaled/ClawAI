import { type Mock, vi } from 'vitest';

import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { BraveAdapter } from '../brave.adapter';
import { runSearchAdapterContract } from './search-adapter-contract';
import { jsonReply } from './support/provider-reply';

global.fetch = vi.fn();

const onNetworkCall = vi.fn(async () => {});
const context = {
  baseUrl: 'https://brave.example/',
  credentials: { apiKey: 'test-key' },
  publicConfig: {},
  timeoutMs: 1000,
  onNetworkCall,
};

const contextReply = {
  grounding: {
    generic: [
      {
        url: 'https://a.example/1',
        title: 'A',
        snippets: ['first passage', 7, '  ', 'second passage'],
      },
      { url: 'https://b.example/2', title: 'B', snippets: [] },
    ],
  },
  sources: {
    'https://a.example/1': {
      age: ['Tuesday, December 29, 2026', '2026-12-29', '1 days ago', '2026-12-29T16:01:09Z'],
    },
    'https://b.example/2': { age: null },
  },
};

const webReply = {
  web: { results: [{ url: 'https://a.example/1', title: 'A', description: 'a' }] },
};

/** A row that keeps the old web search. */
const webContext = { ...context, publicConfig: { llmContext: false } };

/** The URL of the first Brave request. */
const sentUrl = (): URL => {
  const [target] = (global.fetch as Mock).mock.calls[0] as [URL];
  return new URL(String(target));
};

describe('BraveAdapter', () => {
  runSearchAdapterContract(() => new BraveAdapter());

  const adapter = new BraveAdapter();

  beforeEach(() => {
    vi.clearAllMocks();
    (global.fetch as Mock).mockImplementation((target: URL) =>
      Promise.resolve(jsonReply(target.pathname.includes('llm') ? contextReply : webReply)),
    );
  });

  it('asks Brave for the query, the count, English and the United States by default', async () => {
    const response = await adapter.search({ query: 'eu ai act', maxResults: 8 }, context);

    const url = sentUrl();
    expect(`${url.origin}${url.pathname}`).toBe('https://brave.example/res/v1/llm/context');
    expect(url.searchParams.get('q')).toBe('eu ai act');
    expect(url.searchParams.get('count')).toBe('8');
    expect(url.searchParams.get('search_lang')).toBe('en');
    expect(url.searchParams.get('country')).toBe('us');
    expect(response.results.map((result) => result.providerKind)).toEqual([
      SearchProviderKind.BRAVE,
      SearchProviderKind.BRAVE,
    ]);
    expect(onNetworkCall).toHaveBeenCalledTimes(1);
  });

  it("turns each page's passages into its text, with its date", async () => {
    const response = await adapter.search({ query: 'q', maxResults: 8 }, context);

    expect(response.results[0]).toMatchObject({
      url: 'https://a.example/1',
      snippet: 'first passage\nsecond passage',
      pageText: 'first passage\nsecond passage',
      publishedAt: '2026-12-29T16:01:09Z',
      freshness: '1 days ago',
    });
    expect(response.results[1]).toMatchObject({ snippet: null, publishedAt: null });
    expect(response.results[1]).not.toHaveProperty('pageText');
  });

  it('keeps the start of long passages as the snippet and cuts the page text', async () => {
    (global.fetch as Mock).mockResolvedValue(
      jsonReply({
        grounding: {
          generic: [{ url: 'https://a.example/1', title: 'A', snippets: ['x'.repeat(20_000)] }],
        },
      }),
    );

    const [result] = (await adapter.search({ query: 'q', maxResults: 1 }, context)).results;

    expect(result?.snippet).toHaveLength(1_200);
    expect(result?.pageText).toHaveLength(12_000);
  });

  it('asks for the token budget the settings give', async () => {
    const reader = {
      get: (definition: { key: string }) => (definition.key.endsWith('PerUrl') ? 1_000 : 2_000),
    };
    await new BraveAdapter(reader as never).search({ query: 'q', maxResults: 3 }, context);

    expect(sentUrl().searchParams.get('maximum_number_of_urls')).toBe('3');
    expect(sentUrl().searchParams.get('maximum_number_of_tokens')).toBe('2000');
    expect(sentUrl().searchParams.get('maximum_number_of_tokens_per_url')).toBe('1000');
  });

  it('a row with llmContext off keeps the web search and its short description', async () => {
    const response = await adapter.search({ query: 'q', maxResults: 2 }, webContext);
    await adapter.healthCheck(webContext);

    const paths = (global.fetch as Mock).mock.calls.map(([target]) => (target as URL).pathname);
    expect(paths).toEqual(['/res/v1/web/search', '/res/v1/web/search']);
    expect(response.results[0]).toMatchObject({ snippet: 'a' });
    expect(response.results[0]).not.toHaveProperty('pageText');
  });

  // Owner 2026-11-29: a story is searched from the countries it involves, as on Google (`gl`).
  it.each([
    ['de', 'de'],
    ['gb', 'gb'],
    ['sa', 'sa'],
    ['us', 'us'],
  ])('filters.country %s is sent as country=%s', async (country, sent) => {
    await adapter.search({ query: 'q', maxResults: 10, filters: { country } }, context);

    expect(sentUrl().searchParams.get('country')).toBe(sent);
  });

  it.each([
    ['upper case', 'DE'],
    ['a name', 'germany'],
    ['three letters', 'deu'],
    ['an empty string', ''],
    ['a number', 49],
    ['nothing', undefined],
    ['a code Brave does not list', 'eg'],
  ])('%s keeps country=us', async (_name, country) => {
    await adapter.search({ query: 'q', maxResults: 10, filters: { country } }, context);

    expect(sentUrl().searchParams.get('country')).toBe('us');
  });

  it('the health check asks for the United States', async () => {
    await adapter.healthCheck(context);

    expect(sentUrl().searchParams.get('country')).toBe('us');
  });

  it('a base URL ending in many slashes is joined once, in linear time', async () => {
    const started = performance.now();
    await adapter.search(
      { query: 'q', maxResults: 1 },
      { ...context, baseUrl: `https://brave.example${'/'.repeat(200_000)}` },
    );

    expect(performance.now() - started).toBeLessThan(500);
    expect(sentUrl().pathname).toBe('/res/v1/llm/context');
  });

  it('refuses to search without a key', async () => {
    await expect(
      adapter.search({ query: 'q', maxResults: 1 }, { ...context, credentials: {} }),
    ).rejects.toThrow('Brave requires apiKey');
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
