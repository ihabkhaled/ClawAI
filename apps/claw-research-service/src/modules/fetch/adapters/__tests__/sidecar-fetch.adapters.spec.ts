import { Logger } from '@nestjs/common';
import { type Mock, vi } from 'vitest';
import { AppConfig } from '../../../../app/config/app.config';
import { FetchStrategyKind } from '../../../../generated/prisma';
import { Crawl4AiFetchAdapter } from '../crawl4ai-fetch.adapter';
import { FirecrawlFetchAdapter } from '../firecrawl-fetch.adapter';
import { FlareSolverrFetchAdapter } from '../flaresolverr-fetch.adapter';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn() },
}));

const CRAWL4AI_TOKEN = 'test-crawl4ai-token-value-0123456789abcdef';

function jsonResponse(payload: unknown, status = 200): Record<string, unknown> {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  return {
    ok: status >= 200 && status < 300,
    status,
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    }),
  };
}

const ARTICLE =
  '<html><head><title>Sidecar page</title></head><body><p>Rendered by a sidecar</p></body></html>';

function lastRequest(): {
  url: string;
  body: Record<string, unknown>;
  headers: Record<string, string>;
} {
  const [url, init] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls.at(-1) as [
    string,
    { body: string; headers: Record<string, string> },
  ];
  return { url, body: JSON.parse(init.body) as Record<string, unknown>, headers: init.headers };
}

describe('sidecar fetch adapters', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    (AppConfig.get as Mock).mockReturnValue({ CRAWL4AI_API_TOKEN: CRAWL4AI_TOKEN });
  });

  describe('Crawl4AiFetchAdapter', () => {
    it('sends the Crawl4AI API token as a Bearer header', async () => {
      global.fetch = vi.fn().mockResolvedValue(
        jsonResponse({
          success: true,
          results: [
            { url: 'https://example.com/', success: true, status_code: 200, html: ARTICLE },
          ],
        }),
      );

      await new Crawl4AiFetchAdapter().fetchPage({ url: 'https://example.com/' });

      expect(lastRequest().headers['Authorization']).toBe(`Bearer ${CRAWL4AI_TOKEN}`);
      // Per-renderer V8 heap cap: a request body may not set extra_args, so this is how the 512 MB flag reaches /crawl.
      expect(lastRequest().body['browser_config']).toEqual({
        type: 'BrowserConfig',
        params: { headless: true, text_mode: true, memory_saving_mode: true },
      });
    });

    it('reports itself unavailable, without a request, when no token is configured', async () => {
      (AppConfig.get as Mock).mockReturnValue({ CRAWL4AI_API_TOKEN: undefined });
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
      global.fetch = vi.fn();
      const adapter = new Crawl4AiFetchAdapter();

      expect(adapter.supports('https://example.com/')).toBe(false);
      expect(adapter.supports('https://example.org/')).toBe(false);
      await expect(adapter.fetchPage({ url: 'https://example.com/' })).rejects.toThrow(
        /CRAWL4AI_API_TOKEN/u,
      );
      expect(global.fetch).not.toHaveBeenCalled();
      // One clear line per process, not one per fetch.
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toMatch(/CRAWL4AI_API_TOKEN/u);
    });

    it('is available when a token is configured', () => {
      expect(new Crawl4AiFetchAdapter().supports('https://example.com/')).toBe(true);
    });

    it('never puts the token in a log line or an error message', async () => {
      const spies = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map((level) =>
        vi.spyOn(Logger.prototype, level).mockImplementation(() => {}),
      );
      global.fetch = vi.fn().mockResolvedValue(jsonResponse({ detail: 'Unauthorized' }, 401));
      const adapter = new Crawl4AiFetchAdapter();

      adapter.supports('https://example.com/');
      const failure = await adapter
        .fetchPage({ url: 'https://example.com/' })
        .catch((error: unknown) => error);

      expect(String(failure)).not.toContain(CRAWL4AI_TOKEN);
      expect(String(failure)).toMatch(/HTTP 401/u);
      for (const spy of spies) {
        expect(JSON.stringify(spy.mock.calls)).not.toContain(CRAWL4AI_TOKEN);
      }
    });

    it('posts to /crawl on the internal default and extracts the returned HTML', async () => {
      global.fetch = vi.fn().mockResolvedValue(
        jsonResponse({
          success: true,
          results: [
            { url: 'https://example.com/', success: true, status_code: 200, html: ARTICLE },
          ],
        }),
      );

      const result = await new Crawl4AiFetchAdapter().fetchPage({ url: 'https://example.com/' });

      expect(lastRequest().url).toBe('http://crawl4ai:11235/crawl');
      expect(lastRequest().body['urls']).toEqual(['https://example.com/']);
      expect(result.title).toBe('Sidecar page');
      expect(result.content).toContain('Rendered by a sidecar');
      expect(new Crawl4AiFetchAdapter().kind).toBe(FetchStrategyKind.CRAWL4AI);
    });

    it('refuses a page whose final URL landed on a private host', async () => {
      global.fetch = vi.fn().mockResolvedValue(
        jsonResponse({
          success: true,
          results: [
            {
              url: 'https://example.com/',
              success: true,
              status_code: 200,
              html: ARTICLE,
              redirected_url: 'http://10.1.2.3/',
            },
          ],
        }),
      );

      await expect(
        new Crawl4AiFetchAdapter().fetchPage({ url: 'https://example.com/' }),
      ).rejects.toThrow();
    });

    it('never sends a private target to the sidecar', async () => {
      global.fetch = vi.fn();

      await expect(
        new Crawl4AiFetchAdapter().fetchPage({ url: 'http://127.0.0.1/' }),
      ).rejects.toThrow();
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('throws when Crawl4AI reports failure', async () => {
      global.fetch = vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ success: true, results: [{ success: false, error_message: 'timeout' }] }),
        );

      await expect(
        new Crawl4AiFetchAdapter().fetchPage({ url: 'https://example.com/' }),
      ).rejects.toThrow(/timeout/u);
    });
  });

  describe('FlareSolverrFetchAdapter', () => {
    it('sends request.get to /v1 and uses the solved page', async () => {
      global.fetch = vi.fn().mockResolvedValue(
        jsonResponse({
          status: 'ok',
          solution: { url: 'https://example.com/', status: 200, response: ARTICLE },
        }),
      );

      const result = await new FlareSolverrFetchAdapter().fetchPage({
        url: 'https://example.com/',
        strategyConfig: { baseUrl: 'http://flaresolverr:8191' },
      });

      expect(lastRequest().url).toBe('http://flaresolverr:8191/v1');
      expect(lastRequest().body).toMatchObject({ cmd: 'request.get', url: 'https://example.com/' });
      // The Crawl4AI token is Crawl4AI's alone — never handed to another sidecar.
      expect(lastRequest().headers['Authorization']).toBeUndefined();
      expect(result.content).toContain('Rendered by a sidecar');
    });

    it('throws when FlareSolverr could not solve the page', async () => {
      global.fetch = vi
        .fn()
        .mockResolvedValue(jsonResponse({ status: 'error', message: 'Challenge not solved' }));

      await expect(
        new FlareSolverrFetchAdapter().fetchPage({ url: 'https://example.com/' }),
      ).rejects.toThrow(/Challenge not solved/u);
    });
  });

  describe('FirecrawlFetchAdapter', () => {
    it('asks /v2/scrape for raw HTML only, never the Markdown that froze its API', async () => {
      global.fetch = vi.fn().mockResolvedValue(
        jsonResponse({
          success: true,
          data: {
            rawHtml:
              '<html><head><title>FC</title></head><body><p>From Firecrawl</p></body></html>',
            metadata: { title: 'FC', statusCode: 200, url: 'https://example.com/' },
          },
        }),
      );

      const result = await new FirecrawlFetchAdapter().fetchPage({ url: 'https://example.com/' });

      expect(lastRequest().url).toBe('http://firecrawl-api:3002/v2/scrape');
      expect(lastRequest().body).toMatchObject({ formats: ['rawHtml'] });
      expect(result.content).toContain('From Firecrawl');
      expect(result.mimeType).toBe('text/html');
      expect(result.title).toBe('FC');
    });

    it('returns an empty page, not an error, when no HTML came back', async () => {
      global.fetch = vi.fn().mockResolvedValue(
        jsonResponse({
          success: true,
          data: { metadata: { statusCode: 404, url: 'https://example.com/' } },
        }),
      );

      const result = await new FirecrawlFetchAdapter().fetchPage({ url: 'https://example.com/' });

      expect(result.httpStatus).toBe(404);
      expect(result.content).toBe('');
    });

    it('throws when the sidecar answers non-2xx', async () => {
      global.fetch = vi.fn().mockResolvedValue(jsonResponse({}, 503));

      await expect(
        new FirecrawlFetchAdapter().fetchPage({ url: 'https://example.com/' }),
      ).rejects.toThrow(/HTTP 503/u);
    });

    it('refuses a metadata-host base URL whatever the config says', async () => {
      global.fetch = vi.fn();

      await expect(
        new FirecrawlFetchAdapter().fetchPage({
          url: 'https://example.com/',
          strategyConfig: { baseUrl: 'http://169.254.169.254' },
        }),
      ).rejects.toThrow(/metadata host/u);
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });

  describe('shared request guard on the sidecar endpoint', () => {
    it('refuses a sidecar base URL carrying credentials before any request', async () => {
      global.fetch = vi.fn();

      await expect(
        new FlareSolverrFetchAdapter().fetchPage({
          url: 'https://example.com/',
          strategyConfig: { baseUrl: 'http://admin:pw@flaresolverr:8191' },
        }),
      ).rejects.toThrow(/embedded credentials/u);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('never sends a loopback target to any sidecar', async () => {
      global.fetch = vi.fn();

      for (const adapter of [
        new Crawl4AiFetchAdapter(),
        new FlareSolverrFetchAdapter(),
        new FirecrawlFetchAdapter(),
      ]) {
        await expect(adapter.fetchPage({ url: 'http://localhost:4001/' })).rejects.toThrow();
      }
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });
});
