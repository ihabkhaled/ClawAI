import { type Mock, vi } from 'vitest';

import { SerpApiAdapter } from '../serpapi.adapter';
import { jsonReply } from './support/provider-reply';

/**
 * Characterization (plan 13.4.3 item 6): a SerpApi row with no `engine` or `queryParam` in its public config
 * sends exactly the request it sent before engines were configurable. Written against the code as it was.
 */
global.fetch = vi.fn();

const baseContext = {
  baseUrl: 'https://serpapi.example/',
  credentials: { apiKey: 'test-key' },
  timeoutMs: 1000,
  onNetworkCall: vi.fn(async () => {}),
};

const sentUrl = (): string => String(((global.fetch as Mock).mock.calls[0] as [URL])[0]);

describe('SerpApiAdapter request, row without engine fields (pinned)', () => {
  const adapter = new SerpApiAdapter();

  beforeEach(() => {
    vi.clearAllMocks();
    (global.fetch as Mock).mockResolvedValue(jsonReply({ organic_results: [] }));
  });

  it.each([
    ['no config at all', {}],
    ['unrelated keys only', { expansion: true, googleMaxQueries: 3 }],
  ])('minimal request is byte for byte the old one (%s)', async (_name, publicConfig) => {
    await adapter.search({ query: 'eu ai act', maxResults: 8 }, { ...baseContext, publicConfig });

    expect(sentUrl()).toBe(
      'https://serpapi.example/search.json?engine=google&q=eu+ai+act&num=8&api_key=test-key',
    );
  });

  it('a full request keeps the old parameter set and order', async () => {
    await adapter.search(
      { query: 'q', maxResults: 10, start: 20, filters: { language: 'zh', country: 'eg' } },
      { ...baseContext, publicConfig: {} },
    );

    expect(sentUrl()).toBe(
      'https://serpapi.example/search.json?engine=google&q=q&num=10&api_key=test-key&start=20&hl=zh-cn&gl=eg',
    );
  });

  it('the health check is the old one-result ping', async () => {
    (global.fetch as Mock).mockResolvedValue({ ok: true });

    await adapter.healthCheck({ ...baseContext, publicConfig: {} });

    expect(sentUrl()).toBe(
      'https://serpapi.example/search.json?engine=google&q=ping&num=1&api_key=test-key',
    );
  });
});
