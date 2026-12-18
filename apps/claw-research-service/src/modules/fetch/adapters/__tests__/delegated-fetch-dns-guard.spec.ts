import { type Mock, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { hostResolution } from '../../../../common/utilities/dns-guard.utility';
import type { PinnedAddress } from '../../../../common/types/ip-address.types';
import { Crawl4AiFetchAdapter } from '../crawl4ai-fetch.adapter';
import { FirecrawlFetchAdapter } from '../firecrawl-fetch.adapter';
import { FlareSolverrFetchAdapter } from '../flaresolverr-fetch.adapter';
import { HeadlessFetchAdapter } from '../headless-fetch.adapter';
import type { CachedSettingsReader } from '@claw/shared-settings';

const settings = {
  get: (definition: { default: number }) => definition.default,
} as unknown as CachedSettingsReader;

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn() },
}));
vi.mock('patchright', () => ({
  chromium: { connect: vi.fn() },
}));

const { chromium } = (await vi.importMock('patchright')) as { chromium: { connect: Mock } };

/**
 * The strategies that hand a URL to another client (a headless browser or a
 * scraping sidecar) cannot pin the connection. They must still refuse a NAME
 * that resolves inside the network, or the escalation chain walks past the
 * refusal the plain HTTP tier made.
 */
const PRIVATE_ANSWERS: readonly string[] = [
  '127.0.0.1',
  '100.64.0.9',
  'fec0::1',
  '2002:7f00:1::',
  '::ffff:10.0.0.1',
];

const INSIDE = 'https://inside.example.com/';

function resolveByName(privateAddress: string): void {
  hostResolution.resolve = (host: string): Promise<PinnedAddress[]> => {
    const address = host === 'inside.example.com' ? privateAddress : '93.184.216.34';
    return Promise.resolve([{ address, family: address.includes(':') ? 6 : 4 }]);
  };
}

describe('delegated fetch strategies check DNS', () => {
  const original = hostResolution.resolve;
  const appConfigGet = AppConfig.get as Mock;

  beforeEach(() => {
    vi.clearAllMocks();
    appConfigGet.mockReturnValue({
      RESEARCH_DOMAIN_ALLOWLIST: [],
      CRAWL4AI_API_TOKEN: 'unit-test-token',
    });
    global.fetch = vi.fn().mockRejectedValue(new Error('the sidecar must not be called'));
  });

  afterEach(() => {
    hostResolution.resolve = original;
  });

  describe.each([
    ['Crawl4AI', () => new Crawl4AiFetchAdapter()],
    ['Firecrawl', () => new FirecrawlFetchAdapter()],
    ['FlareSolverr', () => new FlareSolverrFetchAdapter()],
  ])('%s', (_name, build) => {
    it.each(PRIVATE_ANSWERS)('never sends a name resolving to %s', async (address) => {
      resolveByName(address);

      await expect(build().fetchPage({ url: INSIDE })).rejects.toThrow(/private\/loopback/u);
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });

  it('refuses a sidecar result whose final URL resolves inside the network', async () => {
    resolveByName('127.0.0.1');
    const bytes = new TextEncoder().encode(
      JSON.stringify({
        success: true,
        results: [{ url: INSIDE, success: true, status_code: 200, html: '<p>internal</p>' }],
      }),
    );
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      body: new ReadableStream({
        start(controller): void {
          controller.enqueue(bytes);
          controller.close();
        },
      }),
    });

    await expect(
      new Crawl4AiFetchAdapter().fetchPage({ url: 'https://example.com/' }),
    ).rejects.toThrow(/private\/loopback/u);
  });

  describe('headless browser', () => {
    type Handler = (route: unknown) => unknown;
    let handler: Handler | null;
    let goto: Mock;
    let finalUrl: Mock;

    beforeEach(() => {
      handler = null;
      goto = vi.fn().mockResolvedValue({
        status: () => 200,
        request: () => ({ redirectedFrom: () => null }),
      });
      finalUrl = vi.fn().mockReturnValue('https://example.com/');
      const page = {
        route: vi.fn((_pattern: string, registered: Handler) => {
          handler = registered;
          return Promise.resolve();
        }),
        goto,
        url: finalUrl,
        content: vi.fn().mockResolvedValue('<html><body><p>text</p></body></html>'),
        waitForLoadState: vi.fn().mockResolvedValue(undefined),
      };
      const newContext = vi.fn().mockResolvedValue({
        newPage: vi.fn().mockResolvedValue(page),
        close: vi.fn().mockResolvedValue(undefined),
        on: vi.fn(),
      });
      chromium.connect.mockResolvedValue({
        newContext,
        close: vi.fn(),
        on: vi.fn(),
        version: () => '140.0.0.0',
      });
    });

    it.each(PRIVATE_ANSWERS)('never opens a name resolving to %s', async (address) => {
      resolveByName(address);

      await expect(new HeadlessFetchAdapter(settings).fetchPage({ url: INSIDE })).rejects.toThrow(
        /private\/loopback/u,
      );
      expect(goto).not.toHaveBeenCalled();
    });

    it('aborts an in-page request to a name resolving inside the network', async () => {
      resolveByName('10.0.0.7');
      await new HeadlessFetchAdapter(settings).fetchPage({ url: 'https://example.com/' });
      const abort = vi.fn().mockResolvedValue(undefined);
      const resume = vi.fn().mockResolvedValue(undefined);

      await handler?.({
        request: () => ({ url: () => INSIDE, resourceType: () => 'fetch' }),
        abort,
        continue: resume,
      });

      expect(abort).toHaveBeenCalledTimes(1);
      expect(resume).not.toHaveBeenCalled();
    });

    it('returns no content when a redirect hop resolves inside the network', async () => {
      resolveByName('127.0.0.1');
      const hop = { url: () => INSIDE, redirectedFrom: () => null };
      goto.mockResolvedValue({ status: () => 200, request: () => ({ redirectedFrom: () => hop }) });

      await expect(
        new HeadlessFetchAdapter(settings).fetchPage({ url: 'https://example.com/' }),
      ).rejects.toThrow(/private\/loopback/u);
    });

    it('refuses an operator-allowlisted private host: the browser reads public hosts only (ADR-292)', async () => {
      appConfigGet.mockReturnValue({ RESEARCH_DOMAIN_ALLOWLIST: ['inside.example.com'] });
      resolveByName('10.0.0.7');
      finalUrl.mockReturnValue(INSIDE);

      await expect(new HeadlessFetchAdapter(settings).fetchPage({ url: INSIDE })).rejects.toThrow(
        /private\/loopback/u,
      );
      expect(goto).not.toHaveBeenCalled();
    });
  });
});
