import { type Mock } from 'vitest';

import type * as FreeSourceHttp from '../utilities/free-source-http.utility';

import { AppConfig } from '../../../app/config/app.config';
import { CommonCrawlAdapter } from '../adapters/common-crawl.adapter';
import { GdeltAdapter } from '../adapters/gdelt.adapter';
import { MarginaliaAdapter } from '../adapters/marginalia.adapter';
import { WaybackAdapter } from '../adapters/wayback.adapter';
import { FreeSourceRateLimitedError } from '../errors/free-source-rate-limited.error';
import type { FreeSourceRequest } from '../types/free-discovery.types';

const getMock = vi.hoisted(() => vi.fn());
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: vi.fn() } }));
vi.mock('../utilities/free-source-http.utility', async (importOriginal) => ({
  ...(await importOriginal<typeof FreeSourceHttp>()),
  freeSourceGet: getMock,
}));

const request = (overrides: Partial<FreeSourceRequest> = {}): FreeSourceRequest => ({
  query: 'solar power villages',
  language: 'fr',
  country: 'FR',
  seedHosts: ['www.example.org', 'news.example.com'],
  maxResults: 15,
  maxBytes: 1000,
  timeoutMs: 1000,
  lookbackDays: 30,
  beforeCall: vi.fn().mockResolvedValue(undefined),
  ...overrides,
});
const urlOf = (call: number): URL => new URL(String(getMock.mock.calls[call]?.[0]));

describe('free source adapters ask the documented endpoints', () => {
  beforeEach(() => getMock.mockReset());

  it('GDELT: one call with the planner language and country, JSON artlist, window and size', async () => {
    getMock.mockResolvedValueOnce('{"articles":[{"url":"https://a.example.org/x","title":"T"}]}');
    const hits = await new GdeltAdapter().search(request());
    expect(hits).toHaveLength(1);
    const url = urlOf(0);
    expect(url.origin + url.pathname).toBe('https://api.gdeltproject.org/api/v2/doc/doc');
    expect(url.searchParams.get('query')).toBe(
      '"solar power villages" sourcelang:french sourcecountry:france',
    );
    expect(url.searchParams.get('mode')).toBe('artlist');
    expect(url.searchParams.get('format')).toBe('json');
    expect(url.searchParams.get('maxrecords')).toBe('15');
    expect(url.searchParams.get('timespan')).toBe('30d');
  });

  it('GDELT: repeats once without the country when the country filter is refused', async () => {
    getMock
      .mockImplementationOnce(() => Promise.reject(new Error('bad country')))
      .mockResolvedValueOnce('{}');
    await expect(new GdeltAdapter().search(request())).resolves.toEqual([]);
    expect(urlOf(1).searchParams.get('query')).not.toContain('sourcecountry');
  });

  it('GDELT: a rate limit is never retried', async () => {
    getMock.mockRejectedValueOnce(new FreeSourceRateLimitedError('GDELT'));
    await expect(new GdeltAdapter().search(request())).rejects.toBeInstanceOf(
      FreeSourceRateLimitedError,
    );
    expect(getMock).toHaveBeenCalledTimes(1);
  });

  it('GDELT: with no country to drop, a failure is the failure', async () => {
    getMock.mockRejectedValueOnce(new Error('down'));
    await expect(new GdeltAdapter().search(request({ country: null }))).rejects.toThrow('down');
    expect(getMock).toHaveBeenCalledTimes(1);
  });

  it('GDELT: a topic with no usable word asks nothing', async () => {
    await expect(new GdeltAdapter().search(request({ query: '!!' }))).resolves.toEqual([]);
    expect(getMock).not.toHaveBeenCalled();
    expect(new GdeltAdapter().isReady()).toBe(true);
  });

  it('Marginalia: sends the key in a header, never the shared public key, and skips without a key', async () => {
    (AppConfig.get as Mock).mockReturnValue({ MARGINALIA_API_KEY: 'k-123' });
    getMock.mockResolvedValueOnce('{"results":[{"url":"https://b.example.org/p"}]}');
    const adapter = new MarginaliaAdapter();
    expect(adapter.isReady()).toBe(true);
    await expect(adapter.search(request())).resolves.toHaveLength(1);
    const options = getMock.mock.calls[0]?.[1] as { headers: Record<string, string> };
    expect(options.headers).toEqual({ 'API-Key': 'k-123' });
    expect(urlOf(0).origin).toBe('https://api2.marginalia-search.com');
    for (const key of [undefined, 'public']) {
      (AppConfig.get as Mock).mockReturnValue({ MARGINALIA_API_KEY: key });
      expect(adapter.isReady()).toBe(false);
      getMock.mockClear();
      await expect(adapter.search(request())).resolves.toEqual([]);
      expect(getMock).not.toHaveBeenCalled();
    }
  });

  it('Common Crawl: reads the newest index once, then asks each seed site with the topic words', async () => {
    getMock
      .mockResolvedValueOnce(
        '[{"id":"CC-MAIN-2026-47","cdx-api":"https://index.commoncrawl.org/CC-MAIN-2026-47-index"}]',
      )
      .mockResolvedValue('{"url":"https://www.example.org/solar-power-2026"}\n');
    const adapter = new CommonCrawlAdapter();
    const hits = await adapter.search(request());
    expect(hits).toHaveLength(2);
    const first = urlOf(1);
    expect(first.pathname).toBe('/CC-MAIN-2026-47-index');
    expect(first.searchParams.get('url')).toBe('example.org');
    expect(first.searchParams.getAll('filter')).toContain('url:.*(villages|solar|power).*');
    expect(urlOf(2).searchParams.get('url')).toBe('news.example.com');
    getMock.mockClear().mockResolvedValue('');
    await adapter.search(request());
    expect(getMock).toHaveBeenCalledTimes(2);
  });

  it('Common Crawl: refuses an index address off the index host or of an unknown shape', async () => {
    for (const bad of [
      '[{"id":"x","cdx-api":"https://evil.example.org/CC-MAIN-2026-47-index"}]',
      '[{"id":"x","cdx-api":"https://index.commoncrawl.org/other"}]',
      '[{"id":"x","cdx-api":"http://index.commoncrawl.org/CC-MAIN-2026-47-index"}]',
      '[]',
    ]) {
      getMock.mockReset().mockResolvedValueOnce(bad);
      await expect(new CommonCrawlAdapter().search(request())).rejects.toThrow(/expected shape/u);
    }
  });

  it('Common Crawl and Wayback skip quietly with no topic word or no site', async () => {
    for (const adapter of [new CommonCrawlAdapter(), new WaybackAdapter()]) {
      await expect(adapter.search(request({ query: 'a b' }))).resolves.toEqual([]);
      await expect(adapter.search(request({ seedHosts: [] }))).resolves.toEqual([]);
    }
    expect(getMock).not.toHaveBeenCalled();
  });

  it('Wayback: one CDX call per seed site, 200 HTML only, original address and timestamp', async () => {
    getMock.mockResolvedValue(
      '[["original","timestamp"],["https://www.example.org/solar-power","20190101000000"]]',
    );
    const hits = await new WaybackAdapter().search(request());
    expect(hits).toHaveLength(2);
    const url = urlOf(0);
    expect(url.origin + url.pathname).toBe('https://web.archive.org/cdx/search/cdx');
    expect(url.searchParams.get('url')).toBe('example.org/*');
    expect(url.searchParams.get('output')).toBe('json');
    expect(url.searchParams.get('fl')).toBe('original,timestamp');
    expect(url.searchParams.getAll('filter')).toEqual([
      'statuscode:200',
      'mimetype:text/html',
      'original:.*(villages|solar|power).*',
    ]);
  });
});
