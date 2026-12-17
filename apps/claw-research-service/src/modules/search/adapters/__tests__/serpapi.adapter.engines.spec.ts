import { type Mock, vi } from 'vitest';

import { SerpApiAdapter } from '../serpapi.adapter';
import { jsonReply } from './support/provider-reply';

/** New engines are proven against SerpApi's documented reply shapes only: no live call was possible. */
global.fetch = vi.fn();

const onNetworkCall = vi.fn(async () => {});
const contextFor = (publicConfig: Record<string, unknown>) => ({
  baseUrl: 'https://serpapi.example',
  credentials: { apiKey: 'test-key' },
  publicConfig,
  timeoutMs: 1000,
  onNetworkCall,
});
const sent = (): URLSearchParams =>
  new URL(String(((global.fetch as Mock).mock.calls[0] as [URL])[0])).searchParams;
const keys = (): string[] => [...sent().keys()];

describe('SerpApiAdapter engines', () => {
  const adapter = new SerpApiAdapter();
  const full = {
    query: 'q',
    maxResults: 10,
    start: 20,
    filters: { language: 'de', country: 'de' },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    (global.fetch as Mock).mockResolvedValue(jsonReply({}));
  });

  it.each([
    ['bing', ['engine', 'q', 'api_key', 'first', 'cc'], { first: '21', cc: 'de' }],
    ['yandex', ['engine', 'text', 'api_key', 'p'], { p: '2' }],
    ['naver', ['engine', 'query', 'api_key', 'page'], { page: '3' }],
    ['baidu', ['engine', 'q', 'rn', 'api_key', 'pn'], { rn: '10', pn: '20' }],
    [
      'google_scholar',
      ['engine', 'q', 'num', 'api_key', 'start', 'hl'],
      { num: '10', start: '20', hl: 'de' },
    ],
  ])('%s sends only the parameters it documents', async (engine, expectedKeys, values) => {
    await adapter.search(full, contextFor({ engine }));

    expect(sent().get('engine')).toBe(engine);
    expect(keys()).toEqual(expectedKeys);
    for (const [name, value] of Object.entries(values)) {
      expect(sent().get(name)).toBe(value);
    }
  });

  it('bing, yandex, naver and baidu never receive Google-only parameters', async () => {
    for (const engine of ['bing', 'yandex', 'naver', 'baidu']) {
      (global.fetch as Mock).mockClear();
      await adapter.search(full, contextFor({ engine }));
      for (const name of ['num', 'hl', 'gl', 'start']) {
        expect(sent().has(name)).toBe(false);
      }
    }
  });

  it('baidu caps results per call at its documented 50', async () => {
    await adapter.search({ query: 'q', maxResults: 80 }, contextFor({ engine: 'baidu' }));

    expect(sent().get('rn')).toBe('50');
  });

  it('youtube sends search_query, gl and hl as given, with no paging', async () => {
    await adapter.search(
      { query: 'q', maxResults: 10, filters: { language: 'zh', country: 'us' } },
      contextFor({ engine: 'youtube' }),
    );

    expect(keys()).toEqual(['engine', 'search_query', 'api_key', 'hl', 'gl']);
    expect(sent().get('hl')).toBe('zh');
  });

  it('a page past the first of an engine with no paging is empty and costs no call', async () => {
    const response = await adapter.search(
      { query: 'q', maxResults: 10, start: 10 },
      contextFor({ engine: 'pinterest' }),
    );

    expect(response.results).toEqual([]);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(onNetworkCall).not.toHaveBeenCalled();
  });

  it('queryParam overrides the engine default and every engine call is counted once', async () => {
    await adapter.search(
      { query: 'hello', maxResults: 5 },
      contextFor({ engine: 'bing', queryParam: 'p_custom' }),
    );

    expect(sent().get('p_custom')).toBe('hello');
    expect(sent().has('q')).toBe(false);
    expect(onNetworkCall).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'yandex',
      'organic_results',
      { position: 1, title: 'T', link: 'https://a.example/1', snippet: 'S' },
    ],
    [
      'naver',
      'web_results',
      { position: 1, title: 'T', link: 'https://a.example/1', snippet: 'S' },
    ],
    [
      'google_scholar',
      'organic_results',
      { title: 'T', link: 'https://a.example/1', snippet: 'S' },
    ],
  ])('%s results are read from %s', async (engine, resultsKey, row) => {
    (global.fetch as Mock).mockResolvedValue(jsonReply({ [resultsKey]: [row] }));

    const response = await adapter.search({ query: 'q', maxResults: 10 }, contextFor({ engine }));

    expect(response.results).toHaveLength(1);
    expect(response.results[0]).toMatchObject({
      url: 'https://a.example/1',
      snippet: 'S',
      title: 'T',
    });
  });

  it('youtube reads video_results with description and published_date', async () => {
    (global.fetch as Mock).mockResolvedValue(
      jsonReply({
        video_results: [
          {
            title: 'V',
            link: 'https://youtube.example/watch?v=1',
            description: 'D',
            published_date: '2 days ago',
          },
        ],
      }),
    );

    const response = await adapter.search(
      { query: 'q', maxResults: 10 },
      contextFor({ engine: 'youtube' }),
    );

    expect(response.results[0]).toMatchObject({ snippet: 'D', publishedAt: '2 days ago' });
  });

  it('pinterest reads pins and drops a pin with no web address', async () => {
    (global.fetch as Mock).mockResolvedValue(
      jsonReply({
        pins: [
          { title: 'A', link: null, description: 'x' },
          { title: 'B', link: 'https://b.example/', description: 'y' },
        ],
      }),
    );

    const response = await adapter.search(
      { query: 'q', maxResults: 10 },
      contextFor({ engine: 'pinterest' }),
    );

    expect(response.results.map((row) => row.url)).toEqual(['https://b.example/']);
  });

  it('a Google-only answer box is not read from another engine', async () => {
    (global.fetch as Mock).mockResolvedValue(
      jsonReply({ organic_results: [], answer_box: { link: 'https://a.example/', answer: 'x' } }),
    );

    const response = await adapter.search(
      { query: 'q', maxResults: 10 },
      contextFor({ engine: 'bing' }),
    );

    expect(response.results).toEqual([]);
  });

  it('an unknown engine is refused at use, before any call', async () => {
    await expect(
      adapter.search({ query: 'q', maxResults: 10 }, contextFor({ engine: 'duckduckgo' })),
    ).rejects.toThrow(/not supported/);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(onNetworkCall).not.toHaveBeenCalled();

    const health = await adapter.healthCheck(contextFor({ engine: 'nope' }));
    expect(health.healthy).toBe(false);
  });
});
