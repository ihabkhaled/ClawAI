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

const webResults = jsonReply({
  web: {
    results: [
      { url: 'https://a.example/1', title: 'A', description: 'a' },
      { url: 'https://b.example/2', title: 'B', description: 'b' },
    ],
  },
});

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
    (global.fetch as Mock).mockResolvedValue(webResults);
  });

  it('asks Brave for the query, the count, English and the United States by default', async () => {
    const response = await adapter.search({ query: 'eu ai act', maxResults: 8 }, context);

    const url = sentUrl();
    expect(`${url.origin}${url.pathname}`).toBe('https://brave.example/res/v1/web/search');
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
    expect(sentUrl().pathname).toBe('/res/v1/web/search');
  });

  it('refuses to search without a key', async () => {
    await expect(
      adapter.search({ query: 'q', maxResults: 1 }, { ...context, credentials: {} }),
    ).rejects.toThrow('Brave requires apiKey');
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
