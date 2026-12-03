import { type Mock, vi } from 'vitest';
import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { FirecrawlAdapter } from '../firecrawl.adapter';
import { runSearchAdapterContract } from './search-adapter-contract';
import { jsonReply } from './support/provider-reply';

global.fetch = vi.fn();

const context = {
  baseUrl: 'https://api.firecrawl.dev',
  credentials: { apiKey: 'k' },
  publicConfig: {},
  timeoutMs: 1000,
};

function answer(body: unknown): void {
  (global.fetch as Mock).mockResolvedValue(jsonReply(body));
}

describe('FirecrawlAdapter', () => {
  runSearchAdapterContract(() => new FirecrawlAdapter());

  const adapter = new FirecrawlAdapter();
  const search = () => adapter.search({ query: 'q', maxResults: 5 }, context);
  const hit = { url: 'https://example.com/a', title: 'A', description: 'snippet' };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reads the v2 answer, where data holds one list per source', async () => {
    answer({ success: true, data: { web: [hit] } });

    const response = await search();

    expect(response.results).toHaveLength(1);
    expect(response.results[0]).toMatchObject({
      url: hit.url,
      title: 'A',
      snippet: 'snippet',
      providerKind: SearchProviderKind.FIRECRAWL,
    });
  });

  it('still reads a flat data list', async () => {
    answer({ success: true, data: [hit] });

    expect((await search()).results).toHaveLength(1);
  });

  it.each([
    ['no data at all', { success: true }],
    ['a v2 answer with no web list', { success: true, data: {} }],
  ])('answers with no results for %s', async (_name, body) => {
    answer(body);

    expect((await search()).results).toEqual([]);
  });

  it('skips a row that has no address', async () => {
    answer({ success: true, data: { web: [{ title: 'no url' }, null, hit] } });

    expect((await search()).results.map((result) => result.url)).toEqual([hit.url]);
  });

  it.each([
    ['text', { success: false, data: 'nope' }],
    ['a number', { data: 5 }],
    ['a web field that is not a list', { data: { web: { url: 'x' } } }],
    ['a body that is not an object', null],
  ])('fails with a fixed sentence when data is %s', async (_name, body) => {
    answer(body);

    await expect(search()).rejects.toThrow('Firecrawl search failed: the answer could not be read');
  });
});
