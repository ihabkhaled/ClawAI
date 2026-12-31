import { type Mock, vi } from 'vitest';
import { SEARCH_REPLY_MAX_BYTES } from '../../../../common/constants/search.constants';
import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { OllamaWebSearchAdapter } from '../ollama-web.adapter';
import { runSearchAdapterContract } from './search-adapter-contract';
import { jsonReply, textReply } from './support/provider-reply';

global.fetch = vi.fn();

describe('OllamaWebSearchAdapter', () => {
  runSearchAdapterContract(() => new OllamaWebSearchAdapter());

  const adapter = new OllamaWebSearchAdapter();
  const context = {
    baseUrl: 'https://ollama.com',
    credentials: {},
    publicConfig: {},
    timeoutMs: 1000,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('healthCheck returns healthy on 200', async () => {
    (global.fetch as Mock).mockResolvedValue({ ok: true, status: 200 });
    const result = await adapter.healthCheck(context);
    expect(result.healthy).toBe(true);
  });

  it('healthCheck falls back to Bing RSS when Ollama Web returns 401', async () => {
    (global.fetch as Mock)
      .mockResolvedValueOnce({ ok: false, status: 401 })
      .mockResolvedValueOnce({ ok: true, status: 200 });
    const result = await adapter.healthCheck(context);
    expect(result.healthy).toBe(true);
  });

  it('search normalizes results and assigns descending scores', async () => {
    (global.fetch as Mock).mockResolvedValue(
      jsonReply({
        results: [
          { title: 'A', url: 'https://x.com/a', content: 'sa' },
          { title: 'B', url: 'https://x.com/b', content: 'sb' },
          { title: 'C', url: 'https://x.com/c', content: 'sc' },
        ],
      }),
    );
    const response = await adapter.search({ query: 'q', maxResults: 3 }, context);
    expect(response.results).toHaveLength(3);
    expect(response.results[0]?.providerKind).toBe(SearchProviderKind.OLLAMA_WEB);
    const scores = response.results.map((r) => r.score);
    expect(scores[0]).toBeGreaterThan(scores[1] ?? 0);
    expect(scores[1]).toBeGreaterThan(scores[2] ?? 0);
  });

  it('hands on the page text of a hit, so the page need not be opened', async () => {
    (global.fetch as Mock).mockResolvedValue(
      jsonReply({
        results: [
          { title: 'q', url: 'https://x.com/a', content: `q ${'long '.repeat(5_000)}` },
          { title: 'q empty', url: 'https://x.com/b' },
        ],
      }),
    );

    const response = await adapter.search({ query: 'q', maxResults: 2 }, context);

    expect(response.results[0]?.pageText).toHaveLength(12_000);
    expect(response.results[1]).not.toHaveProperty('pageText');
  });

  it('search falls back to DuckDuckGo HTML when Ollama Web is unauthorized', async () => {
    (global.fetch as Mock).mockResolvedValueOnce({ ok: false, status: 401 }).mockResolvedValueOnce(
      textReply(`
          <html>
            <body>
              <a class="result__a" href="//duckduckgo.com/l/?uddg=${encodeURIComponent('https://example.com/a')}">A</a>
              <a class="result__snippet">Snippet A</a>
              <a class="result__a" href="//duckduckgo.com/l/?uddg=${encodeURIComponent('https://example.com/b')}">B</a>
              <a class="result__snippet">Snippet B</a>
            </body>
          </html>`),
    );

    const response = await adapter.search({ query: 'q', maxResults: 2 }, context);

    expect(response.results).toHaveLength(2);
    expect(response.results[0]?.url).toBe('https://example.com/a');
    expect(response.results[1]?.url).toBe('https://example.com/b');
    expect(response.results[0]?.snippet).toBe('Snippet A');
  });

  it('falls back when Ollama Web results are weakly matched to the query', async () => {
    (global.fetch as Mock)
      .mockResolvedValueOnce(
        jsonReply({
          results: [
            {
              title: 'Recycle Bin help in Windows',
              url: 'https://support.microsoft.com/recycle-bin',
              content: 'Find the recycle bin icon in Windows.',
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        textReply(`
          <html>
            <body>
              <a class="result__a" href="//duckduckgo.com/l/?uddg=${encodeURIComponent('https://learn.microsoft.com/windows/release-health/status-windows-11-24h2')}">Known issues in Windows 11, version 24H2</a>
              <a class="result__snippet">Current known issues for Windows 11, version 24H2.</a>
            </body>
          </html>`),
      );

    const response = await adapter.search(
      { query: 'Windows 11 24H2 known issues', maxResults: 5 },
      context,
    );

    expect(response.results).toHaveLength(1);
    expect(response.results[0]?.title).toContain('24H2');
    expect(response.warnings ?? []).toHaveLength(0);
  });

  it('withholds evidence when both providers return weakly matched results', async () => {
    const onNetworkCall = vi.fn(async () => {});
    const onNetworkCallUnpaid = vi.fn();
    (global.fetch as Mock)
      .mockResolvedValueOnce(
        jsonReply({
          results: [
            {
              title: 'Recycle Bin help in Windows',
              url: 'https://support.microsoft.com/recycle-bin',
              content: 'Find the recycle bin icon in Windows.',
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        textReply(`
          <html>
            <body>
              <a class="result__a" href="//duckduckgo.com/l/?uddg=${encodeURIComponent('https://support.microsoft.com/windows')}">Windows help and learning</a>
              <a class="result__snippet">Find help and learning resources for Windows.</a>
            </body>
          </html>`),
      )
      .mockResolvedValueOnce(
        textReply(`<?xml version="1.0"?>
          <rss version="2.0">
            <channel>
              <item>
                <title>Windows help and learning</title>
                <link>https://support.microsoft.com/windows</link>
                <description>Find help and learning resources for Windows.</description>
              </item>
            </channel>
          </rss>`),
      );

    const response = await adapter.search(
      { query: 'Windows 11 24H2 known issues', maxResults: 5 },
      { ...context, onNetworkCall, onNetworkCallUnpaid },
    );

    expect(response.results).toHaveLength(0);
    expect(response.warnings?.[0]).toMatch(/withheld/i);
    expect(onNetworkCall).toHaveBeenCalledTimes(3);
    // The two keyless engines cost nothing; only the vendor that answered is paid.
    expect(onNetworkCallUnpaid).toHaveBeenCalledTimes(2);
  });

  it('counts a failed primary request and both fallback dispatches', async () => {
    const onNetworkCall = vi.fn(async () => {});
    const onNetworkCallUnpaid = vi.fn();
    (global.fetch as Mock)
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: false, status: 503 });

    await adapter.search(
      { query: 'latest platform release', maxResults: 5 },
      { ...context, onNetworkCall, onNetworkCallUnpaid },
    );

    expect(onNetworkCall).toHaveBeenCalledTimes(3);
    expect(onNetworkCallUnpaid).toHaveBeenCalledTimes(3);
  });

  it('reads the Bing RSS fallback items, CDATA and entities included', async () => {
    (global.fetch as Mock)
      .mockResolvedValueOnce({ ok: false, status: 401 })
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce(
        textReply(`<rss><channel>
          <item><title><![CDATA[Release notes &amp; known issues]]></title>
            <link>https://example.com/release</link><description>Release <b>notes</b></description></item>
          <item><title>No link here</title></item>
          <item><title>Platform release history</title><link>https://example.com/history</link></item>
        </channel></rss>`),
      );

    const response = await adapter.search(
      { query: 'platform release notes', maxResults: 5 },
      context,
    );

    const read = response.results
      .map((result) => [result.url, result.title, result.snippet])
      .sort(([left], [right]) => String(left).localeCompare(String(right)));
    expect(read).toEqual([
      ['https://example.com/history', 'Platform release history', null],
      ['https://example.com/release', 'Release notes & known issues', 'Release  notes'],
    ]);
  });

  it('does not read a keyless fallback page over the size limit', async () => {
    const oversized = `<rss><channel><item><title>Platform release notes</title>
      <link>https://example.com/release</link></item>${' '.repeat(SEARCH_REPLY_MAX_BYTES)}`;
    (global.fetch as Mock)
      .mockResolvedValueOnce({ ok: false, status: 401 })
      .mockResolvedValueOnce(textReply(oversized))
      .mockResolvedValueOnce(textReply(oversized));

    const response = await adapter.search(
      { query: 'platform release notes', maxResults: 5 },
      context,
    );

    expect(response.results).toEqual([]);
    expect(response.warnings?.[0]).toMatch(
      /Fallback search also failed: It could not be processed\.$/,
    );
  });

  // 2026-11-29: the old DuckDuckGo pattern took 52 s on 64 KB of result links with no snippet,
  // and the Bing item pattern 1.2 s on 200 KB of unclosed items. Both fallbacks are web input.
  it('both keyless fallbacks read 400 KB hostile answers in under a second', async () => {
    (global.fetch as Mock)
      .mockResolvedValueOnce({ ok: false, status: 401 })
      .mockResolvedValueOnce(textReply('<a class="result__a" href="x">t</a>'.repeat(11_500)))
      .mockResolvedValueOnce(textReply(`<rss>${'<item><title>'.repeat(31_000)}`));

    const started = performance.now();
    const response = await adapter.search({ query: 'q', maxResults: 5 }, context);

    expect(performance.now() - started).toBeLessThan(1000);
    expect(response.results).toEqual([]);
  });
});
