import { type Mock, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { SIDECAR_MAX_RESPONSE_BYTES } from '../../../../common/constants/fetch.constants';
import { hostResolution } from '../../../../common/utilities/dns-guard.utility';
import type { PinnedAddress } from '../../../../common/types/ip-address.types';
import { Crawl4AiFetchAdapter } from '../crawl4ai-fetch.adapter';
import { FirecrawlFetchAdapter } from '../firecrawl-fetch.adapter';
import { FlareSolverrFetchAdapter } from '../flaresolverr-fetch.adapter';
import type { FetchStrategyAdapter } from '../fetch-strategy-adapter.interface';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn() },
}));

/**
 * TD-047, the sidecar half (ADR-245 amendment). The three scraping sidecars fetch the page from
 * their own container, so research-service cannot pin that connection. What it can do, and what
 * these specs hold it to: the page address is judged (syntax, then the resolved answers) before
 * anything is handed over; the sidecar's own address is a constant, whatever a configuration row
 * says; the Crawl4AI credential goes to that address only; and the reply is bounded in size and
 * time. Real adapters, a fake resolver, a fake `fetch`.
 */
const TOKEN = 'unit-test-crawl4ai-token-0123456789abcdef';
const ADAPTERS: ReadonlyArray<readonly [string, () => FetchStrategyAdapter, string]> = [
  ['Crawl4AI', () => new Crawl4AiFetchAdapter(), 'http://crawl4ai:11235'],
  ['FlareSolverr', () => new FlareSolverrFetchAdapter(), 'http://flaresolverr:8191'],
  ['Firecrawl', () => new FirecrawlFetchAdapter(), 'http://firecrawl-api:3002'],
];

function answerNames(table: Readonly<Record<string, string>>): void {
  hostResolution.resolve = (host: string): Promise<PinnedAddress[]> => {
    const address = table[host] ?? '93.184.216.34';
    return Promise.resolve([{ address, family: address.includes(':') ? 6 : 4 }]);
  };
}

function bytesOf(payload: unknown): Uint8Array {
  return new TextEncoder().encode(typeof payload === 'string' ? payload : JSON.stringify(payload));
}

function bodyOf(chunks: readonly Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });
}

describe('sidecar clients: the egress guard (TD-047)', () => {
  const original = hostResolution.resolve;
  const appConfigGet = AppConfig.get as Mock;
  let fetchMock: Mock;

  beforeEach(() => {
    vi.clearAllMocks();
    appConfigGet.mockReturnValue({ RESEARCH_DOMAIN_ALLOWLIST: [], CRAWL4AI_API_TOKEN: TOKEN });
    answerNames({});
    fetchMock = vi.fn().mockRejectedValue(new Error('the sidecar must not be called'));
    global.fetch = fetchMock;
  });

  afterEach(() => {
    hostResolution.resolve = original;
  });

  describe.each(ADAPTERS)('%s', (_name, build, ownBase) => {
    it.each([
      ['a base URL on another host', 'http://attacker.example:8080'],
      ['a base URL on the right host and another port', ownBase.replace(/:\d+$/u, ':9')],
      ['a base URL that is a name resolving to metadata', 'http://metadata.attacker.example'],
      ['a private address', 'http://10.0.0.5:11235'],
      ['the sidecar over https', ownBase.replace('http:', 'https:')],
    ])('never hands a page to %s, and sends no credential there', async (_label, baseUrl) => {
      answerNames({ 'metadata.attacker.example': '169.254.169.254' });

      await expect(
        build().fetchPage({ url: 'https://example.com/', strategyConfig: { baseUrl } }),
      ).rejects.toThrow(/sidecar/iu);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('still uses its own address when the configuration row names it', async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        body: bodyOf([bytesOf({ success: false, status: 'error', message: 'nope' })]),
      });

      await expect(
        build().fetchPage({ url: 'https://example.com/', strategyConfig: { baseUrl: ownBase } }),
      ).rejects.toThrow();

      expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(new RegExp(`^${ownBase}/`, 'u'));
    });

    it.each([
      [
        'a name that resolves to the AWS metadata address',
        'https://meta.example.com/',
        '169.254.169.254',
      ],
      [
        'a name that resolves to the IPv6 metadata address',
        'https://meta.example.com/',
        'fd00:ec2::254',
      ],
      [
        'a name that resolves to a mapped metadata address',
        'https://meta.example.com/',
        '::ffff:a9fe:a9fe',
      ],
      [
        'a name that resolves to the ECS credential address',
        'https://meta.example.com/',
        '169.254.170.2',
      ],
      ['a name that resolves to loopback', 'https://meta.example.com/', '127.0.0.1'],
      ['a name that resolves to a private address', 'https://meta.example.com/', '192.168.1.10'],
    ])('never forwards %s', async (_label, url, answer) => {
      answerNames({ 'meta.example.com': answer });

      await expect(build().fetchPage({ url })).rejects.toThrow();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([
      'http://169.254.169.254/latest/meta-data/',
      'http://[::ffff:169.254.169.254]/',
      'http://2130706433/',
      'http://0x7f.1/',
      'http://localhost:6379/',
      'http://user:pass@example.com/',
      'file:///etc/passwd',
      'ftp://example.com/file',
      'gopher://example.com/',
      'not a url',
    ])('never forwards the address %s', async (url) => {
      await expect(build().fetchPage({ url })).rejects.toThrow();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('stops waiting for a sidecar that never answers, at the caller deadline', async () => {
      fetchMock.mockImplementation(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(init.signal?.reason), {
              once: true,
            });
          }),
      );

      const started = Date.now();
      await expect(
        build().fetchPage({ url: 'https://example.com/', timeoutMs: 120 }),
      ).rejects.toThrow();

      expect(Date.now() - started).toBeLessThan(2_000);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('refuses a reply larger than the cap without keeping it', async () => {
      const chunk = new Uint8Array(1024 * 1024);
      const oversize = Array.from(
        { length: SIDECAR_MAX_RESPONSE_BYTES / chunk.length + 1 },
        () => chunk,
      );
      fetchMock.mockResolvedValue({ ok: true, status: 200, body: bodyOf(oversize) });

      await expect(build().fetchPage({ url: 'https://example.com/' })).rejects.toThrow(
        /exceeds max size/u,
      );
    });

    it('never follows a redirect the sidecar address itself sends', async () => {
      fetchMock.mockResolvedValue({ ok: true, status: 200, body: bodyOf([bytesOf({})]) });
      await build()
        .fetchPage({ url: 'https://example.com/' })
        .catch(() => {});

      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(init.redirect).toBe('error');
      expect(init.method).toBe('POST');
    });
  });

  it('sends the Crawl4AI credential to its own address and to no other sidecar', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, body: bodyOf([bytesOf({})]) });

    for (const [, build] of ADAPTERS) {
      await build()
        .fetchPage({ url: 'https://example.com/' })
        .catch(() => {});
    }

    const sent = fetchMock.mock.calls.map(([url, init]) => ({
      url: String(url),
      auth: (init as { headers: Record<string, string> }).headers['Authorization'],
    }));
    expect(sent).toHaveLength(3);
    for (const call of sent) {
      expect(call.auth).toBe(
        call.url.startsWith('http://crawl4ai:11235/') ? `Bearer ${TOKEN}` : undefined,
      );
    }
  });
});
