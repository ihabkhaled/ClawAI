import { Logger } from '@nestjs/common';
import { type Mock, vi } from 'vitest';
import { BlockSignalKind } from '../../../../common/enums/block-signal-kind.enum';
import { ResearchErrorCode } from '../../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../../common/errors/business.exception';
import { FetchStrategyKind } from '../../../../generated/prisma';
import { FETCH_STRATEGY_MAX_ATTEMPTS } from '../../constants/fetch-strategy.constants';
import {
  THIN_PAGE_LOGIN_NOTICE,
  THIN_PAGE_NOTICE_PREFIX,
} from '../../constants/thin-content.constants';
import { FetchRenderHint } from '../../enums/fetch-render-hint.enum';
import { FetchEscalationError } from '../../errors/fetch-escalation.error';
import { FetchStrategyOrchestratorService } from '../fetch-strategy-orchestrator.service';
import type { FetchStrategyConfigRepository } from '../../repositories/fetch-strategy-config.repository';
import type { HostStrategyMemoryRepository } from '../../repositories/host-strategy-memory.repository';
import type { FetchStrategyRegistryService } from '../fetch-strategy-registry.service';
import type { HostRateLimiter } from '../../utilities/host-rate-limiter.utility';

const LONG_TEXT = 'a'.repeat(500);

function page(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    url: 'https://example.com/',
    finalUrl: 'https://example.com/',
    httpStatus: 200,
    mimeType: 'text/html',
    title: null,
    content: LONG_TEXT,
    links: [],
    byteSize: 500,
    cacheHit: false,
    latencyMs: 5,
    ...overrides,
  };
}

const SHELL = { content: 'Loading', rawHtml: '<div id="root"></div><script src="a.js"></script>' };

function config(kind: FetchStrategyKind, tier: number, publicConfig: Record<string, unknown> = {}) {
  return { kind, enabled: true, tier, publicConfig, timeoutMs: 10_000 };
}

describe('FetchStrategyOrchestratorService', () => {
  let configs: { listEnabledByTier: Mock };
  let hostMemory: { findByHost: Mock; recordSuccess: Mock; recordFailure: Mock };
  let adapters: Map<
    FetchStrategyKind,
    { kind: FetchStrategyKind; fetchPage: Mock; supports?: Mock }
  >;
  let rateLimiter: { waitForTurn: Mock };
  let orchestrator: FetchStrategyOrchestratorService;
  let logSpy: Mock;

  function adapter(kind: FetchStrategyKind, ...results: Array<Record<string, unknown> | Error>) {
    const fetchPage = vi.fn();
    for (const result of results) {
      if (result instanceof Error) {
        fetchPage.mockRejectedValueOnce(result);
      } else {
        fetchPage.mockResolvedValueOnce(result);
      }
    }
    const entry: { kind: FetchStrategyKind; fetchPage: Mock; supports?: Mock } = {
      kind,
      fetchPage,
    };
    adapters.set(kind, entry);
    return entry;
  }

  beforeEach(() => {
    configs = { listEnabledByTier: vi.fn() };
    hostMemory = {
      findByHost: vi.fn().mockResolvedValue(null),
      recordSuccess: vi.fn(),
      recordFailure: vi.fn(),
    };
    adapters = new Map();
    rateLimiter = { waitForTurn: vi.fn().mockResolvedValue(undefined) };
    const registry = { get: (kind: FetchStrategyKind) => adapters.get(kind) };
    orchestrator = new FetchStrategyOrchestratorService(
      configs as unknown as FetchStrategyConfigRepository,
      hostMemory as unknown as HostStrategyMemoryRepository,
      registry as unknown as FetchStrategyRegistryService,
      rateLimiter as unknown as HostRateLimiter,
    );
    logSpy = vi.fn();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(logSpy);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns the first unblocked result and stamps servedBy', async () => {
    configs.listEnabledByTier.mockResolvedValue([config(FetchStrategyKind.HTTP_PLAIN, 10)]);
    adapter(FetchStrategyKind.HTTP_PLAIN, page());

    const escalation = await orchestrator.fetchWithEscalation({ url: 'https://example.com/' });

    expect(escalation.winningStrategy).toBe(FetchStrategyKind.HTTP_PLAIN);
    expect(escalation.result.servedBy).toBe(FetchStrategyKind.HTTP_PLAIN);
    expect(hostMemory.recordSuccess).toHaveBeenCalledWith(
      'example.com',
      FetchStrategyKind.HTTP_PLAIN,
    );
  });

  it('escalates a 403 to the TLS-impersonating tier', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.HTTP_PLAIN, 10),
      config(FetchStrategyKind.HTTP_TLS_IMPERSONATE, 20),
    ]);
    adapter(FetchStrategyKind.HTTP_PLAIN, page({ httpStatus: 403, content: 'Forbidden' }));
    adapter(FetchStrategyKind.HTTP_TLS_IMPERSONATE, page());

    const escalation = await orchestrator.fetchWithEscalation({ url: 'https://example.com/' });

    expect(escalation.winningStrategy).toBe(FetchStrategyKind.HTTP_TLS_IMPERSONATE);
    expect(escalation.result.attempts).toEqual([
      { kind: FetchStrategyKind.HTTP_PLAIN, outcome: 'BLOCKED' },
      { kind: FetchStrategyKind.HTTP_TLS_IMPERSONATE, outcome: 'SUCCESS' },
    ]);
    expect(hostMemory.recordFailure).toHaveBeenCalledWith(
      'example.com',
      FetchStrategyKind.HTTP_PLAIN,
      BlockSignalKind.FORBIDDEN,
    );
  });

  it('stops the whole chain on 401 — credentials are never worked around', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.HTTP_PLAIN, 10),
      config(FetchStrategyKind.HTTP_TLS_IMPERSONATE, 20),
      config(FetchStrategyKind.ARCHIVE_SNAPSHOT, 80),
    ]);
    adapter(FetchStrategyKind.HTTP_PLAIN, page({ httpStatus: 401, content: 'Sign in' }));
    const tls = adapter(FetchStrategyKind.HTTP_TLS_IMPERSONATE, page());
    const archive = adapter(FetchStrategyKind.ARCHIVE_SNAPSHOT, page());

    await expect(
      orchestrator.fetchWithEscalation({ url: 'https://example.com/' }),
    ).rejects.toBeInstanceOf(FetchEscalationError);
    expect(tls.fetchPage).not.toHaveBeenCalled();
    expect(archive.fetchPage).not.toHaveBeenCalled();
  });

  it('sends a dead page straight to the archive, skipping every live tier', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.HTTP_PLAIN, 10),
      config(FetchStrategyKind.HEADLESS_BROWSER, 30),
      config(FetchStrategyKind.ARCHIVE_SNAPSHOT, 80),
    ]);
    adapter(FetchStrategyKind.HTTP_PLAIN, page({ httpStatus: 404, content: 'Not found' }));
    const headless = adapter(FetchStrategyKind.HEADLESS_BROWSER, page());
    adapter(FetchStrategyKind.ARCHIVE_SNAPSHOT, page({ archivedAt: '2020-01-01T00:00:00.000Z' }));

    const escalation = await orchestrator.fetchWithEscalation({ url: 'https://example.com/gone' });

    expect(escalation.winningStrategy).toBe(FetchStrategyKind.ARCHIVE_SNAPSHOT);
    expect(headless.fetchPage).not.toHaveBeenCalled();
  });

  it('only lets FlareSolverr run after a JS challenge was actually seen', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.HTTP_PLAIN, 10),
      config(FetchStrategyKind.FLARESOLVERR, 50),
      config(FetchStrategyKind.READER_PROXY, 70),
    ]);
    adapter(FetchStrategyKind.HTTP_PLAIN, page({ httpStatus: 403, content: 'Forbidden' }));
    const flare = adapter(FetchStrategyKind.FLARESOLVERR, page());
    adapter(FetchStrategyKind.READER_PROXY, page({ mimeType: 'text/markdown' }));

    const escalation = await orchestrator.fetchWithEscalation({ url: 'https://example.com/' });

    expect(flare.fetchPage).not.toHaveBeenCalled();
    expect(escalation.winningStrategy).toBe(FetchStrategyKind.READER_PROXY);
  });

  it('runs FlareSolverr after a Cloudflare interstitial', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.HTTP_PLAIN, 10),
      config(FetchStrategyKind.FLARESOLVERR, 50),
    ]);
    adapter(FetchStrategyKind.HTTP_PLAIN, page({ httpStatus: 503, content: 'Just a moment...' }));
    adapter(FetchStrategyKind.FLARESOLVERR, page());

    const escalation = await orchestrator.fetchWithEscalation({ url: 'https://example.com/' });

    expect(escalation.winningStrategy).toBe(FetchStrategyKind.FLARESOLVERR);
  });

  it('skips a strategy whose supports() is false without counting an attempt', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.OFFICIAL_API, 0),
      config(FetchStrategyKind.HTTP_PLAIN, 10),
    ]);
    const official = adapter(FetchStrategyKind.OFFICIAL_API, page());
    official.supports = vi.fn().mockReturnValue(false);
    adapter(FetchStrategyKind.HTTP_PLAIN, page());

    const escalation = await orchestrator.fetchWithEscalation({ url: 'https://example.com/' });

    expect(official.fetchPage).not.toHaveBeenCalled();
    expect(escalation.attempts).toHaveLength(1);
  });

  it('returns the longest live thin result when every renderer is thin too — never the archive', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.HTTP_PLAIN, 10),
      config(FetchStrategyKind.HEADLESS_BROWSER, 30),
      config(FetchStrategyKind.ARCHIVE_SNAPSHOT, 80),
    ]);
    adapter(FetchStrategyKind.HTTP_PLAIN, page(SHELL));
    adapter(FetchStrategyKind.HEADLESS_BROWSER, page({ ...SHELL, content: 'Loaded a bit' }));
    const archive = adapter(FetchStrategyKind.ARCHIVE_SNAPSHOT, page());

    const escalation = await orchestrator.fetchWithEscalation({ url: 'https://example.com/' });

    expect(archive.fetchPage).not.toHaveBeenCalled();
    expect(escalation.winningStrategy).toBe(FetchStrategyKind.HEADLESS_BROWSER);
    // Labelled, never presented as read.
    expect(escalation.result.content.startsWith(THIN_PAGE_NOTICE_PREFIX)).toBe(true);
    expect(escalation.result.content.endsWith('Loaded a bit')).toBe(true);
    expect(escalation.result.thinContent).toBe(true);
  });

  it('labels a login wall that stayed thin as needing sign-in', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.HTTP_PLAIN, 10),
      config(FetchStrategyKind.HEADLESS_BROWSER, 30),
    ]);
    adapter(FetchStrategyKind.HTTP_PLAIN, page(SHELL));
    adapter(
      FetchStrategyKind.HEADLESS_BROWSER,
      page({ ...SHELL, content: 'Please sign in to continue' }),
    );

    const escalation = await orchestrator.fetchWithEscalation({ url: 'https://example.com/' });

    expect(escalation.result.content).toContain(THIN_PAGE_LOGIN_NOTICE);
  });

  describe('thin-content escalation', () => {
    const PREVIEW_STUB = {
      content: 'Check out this chat Check out this chat',
      rawHtml:
        '<html><head><meta property="og:title" content="Check out this chat"></head><body><a href="/">Check out this chat</a></body></html>',
      metadata: {
        description: null,
        robotsDirective: null,
        canonicalUrl: null,
        hreflangAlternates: [],
        openGraph: { title: 'Check out this chat' },
        twitterCard: {},
        jsonLd: [],
        feedUrls: [],
      },
    };

    it('does not count a script-free link-preview stub as read: escalates to the renderer', async () => {
      configs.listEnabledByTier.mockResolvedValue([
        config(FetchStrategyKind.HTTP_PLAIN, 10),
        config(FetchStrategyKind.HTTP_TLS_IMPERSONATE, 20),
        config(FetchStrategyKind.HEADLESS_BROWSER, 30),
      ]);
      adapter(FetchStrategyKind.HTTP_PLAIN, page(PREVIEW_STUB));
      const tls = adapter(FetchStrategyKind.HTTP_TLS_IMPERSONATE, page());
      adapter(FetchStrategyKind.HEADLESS_BROWSER, page({ content: LONG_TEXT }));

      const escalation = await orchestrator.fetchWithEscalation({
        url: 'https://chatgpt.com/share/x',
      });

      expect(escalation.attempts.map((a) => [a.kind, a.blockSignal])).toEqual([
        [FetchStrategyKind.HTTP_PLAIN, BlockSignalKind.EMPTY_JS_SHELL],
        [FetchStrategyKind.HEADLESS_BROWSER, BlockSignalKind.NONE],
      ]);
      expect(tls.fetchPage).not.toHaveBeenCalled();
      expect(escalation.result.servedBy).toBe(FetchStrategyKind.HEADLESS_BROWSER);
      expect(escalation.result.thinContent).toBeUndefined();
    });

    it('escalates past a "JavaScript is not available" wall longer than the shell floor', async () => {
      configs.listEnabledByTier.mockResolvedValue([
        config(FetchStrategyKind.HTTP_PLAIN, 10),
        config(FetchStrategyKind.CRAWL4AI, 40),
      ]);
      const wall = `JavaScript is not available. ${'Please enable it or switch to a supported browser. '.repeat(6)}`;
      adapter(
        FetchStrategyKind.HTTP_PLAIN,
        page({ content: wall, rawHtml: `<noscript>${wall}</noscript>` }),
      );
      adapter(FetchStrategyKind.CRAWL4AI, page());

      const escalation = await orchestrator.fetchWithEscalation({
        url: 'https://x.com/a/status/1',
      });

      expect(escalation.winningStrategy).toBe(FetchStrategyKind.CRAWL4AI);
    });

    it('keeps an honest short static page (no scripts, no social card) on the plain tier', async () => {
      configs.listEnabledByTier.mockResolvedValue([
        config(FetchStrategyKind.HTTP_PLAIN, 10),
        config(FetchStrategyKind.HEADLESS_BROWSER, 30),
      ]);
      adapter(
        FetchStrategyKind.HTTP_PLAIN,
        page({
          content: 'Example Domain. This domain is for use in examples.',
          rawHtml: '<p>Example Domain</p>',
        }),
      );
      const headless = adapter(FetchStrategyKind.HEADLESS_BROWSER, page());

      const escalation = await orchestrator.fetchWithEscalation({ url: 'https://example.com/' });

      expect(escalation.winningStrategy).toBe(FetchStrategyKind.HTTP_PLAIN);
      expect(headless.fetchPage).not.toHaveBeenCalled();
    });

    it('never escalates past a 401 login refusal', async () => {
      configs.listEnabledByTier.mockResolvedValue([
        config(FetchStrategyKind.HTTP_PLAIN, 10),
        config(FetchStrategyKind.HEADLESS_BROWSER, 30),
      ]);
      adapter(FetchStrategyKind.HTTP_PLAIN, page({ httpStatus: 401, content: 'Sign in' }));
      const headless = adapter(FetchStrategyKind.HEADLESS_BROWSER, page());

      await expect(
        orchestrator.fetchWithEscalation({ url: 'https://example.com/' }),
      ).rejects.toBeInstanceOf(FetchEscalationError);
      expect(headless.fetchPage).not.toHaveBeenCalled();
    });
  });

  describe('render hint (tier ordering only)', () => {
    it('js hint: plain is still tried first; the renderer follows only when plain was blocked', async () => {
      configs.listEnabledByTier.mockResolvedValue([
        config(FetchStrategyKind.HTTP_PLAIN, 10),
        config(FetchStrategyKind.HTTP_TLS_IMPERSONATE, 20),
        config(FetchStrategyKind.HEADLESS_BROWSER, 30),
      ]);
      adapter(FetchStrategyKind.HTTP_PLAIN, page({ httpStatus: 403, content: 'Forbidden' }));
      const tls = adapter(FetchStrategyKind.HTTP_TLS_IMPERSONATE, page());
      adapter(FetchStrategyKind.HEADLESS_BROWSER, page());

      const escalation = await orchestrator.fetchWithEscalation(
        { url: 'https://example.com/' },
        { renderHint: FetchRenderHint.JS },
      );

      expect(escalation.attempts.map((a) => a.kind)).toEqual([
        FetchStrategyKind.HTTP_PLAIN,
        FetchStrategyKind.HEADLESS_BROWSER,
      ]);
      expect(tls.fetchPage).not.toHaveBeenCalled();
    });

    it('stealth hint with no block observed never attempts an evasion tier: plain serves', async () => {
      configs.listEnabledByTier.mockResolvedValue([
        config(FetchStrategyKind.HTTP_PLAIN, 10),
        config(FetchStrategyKind.HTTP_TLS_IMPERSONATE, 20),
        config(FetchStrategyKind.HEADLESS_BROWSER, 30),
        config(FetchStrategyKind.FLARESOLVERR, 50),
      ]);
      adapter(FetchStrategyKind.HTTP_PLAIN, page());
      const tls = adapter(FetchStrategyKind.HTTP_TLS_IMPERSONATE, page());
      const headless = adapter(FetchStrategyKind.HEADLESS_BROWSER, page());
      const flare = adapter(FetchStrategyKind.FLARESOLVERR, page());

      const escalation = await orchestrator.fetchWithEscalation(
        { url: 'https://example.com/' },
        { renderHint: FetchRenderHint.STEALTH },
      );

      expect(escalation.winningStrategy).toBe(FetchStrategyKind.HTTP_PLAIN);
      expect(escalation.attempts).toHaveLength(1);
      for (const evasion of [tls, headless, flare]) {
        expect(evasion.fetchPage).not.toHaveBeenCalled();
      }
    });

    it('never enables a disabled sidecar and keeps excludeKinds: the hint cannot add a tier', async () => {
      configs.listEnabledByTier.mockResolvedValue([
        config(FetchStrategyKind.HTTP_PLAIN, 10),
        config(FetchStrategyKind.HEADLESS_BROWSER, 30),
      ]);
      adapter(FetchStrategyKind.HTTP_PLAIN, page());
      const headless = adapter(FetchStrategyKind.HEADLESS_BROWSER, page());
      adapter(FetchStrategyKind.CRAWL4AI, page());

      const escalation = await orchestrator.fetchWithEscalation(
        { url: 'https://example.com/' },
        { renderHint: FetchRenderHint.JS, excludeKinds: [FetchStrategyKind.HEADLESS_BROWSER] },
      );

      expect(headless.fetchPage).not.toHaveBeenCalled();
      expect(escalation.winningStrategy).toBe(FetchStrategyKind.HTTP_PLAIN);
    });

    it('still stops on a refusal: a 401 ends the chain, no hinted tier runs after it', async () => {
      configs.listEnabledByTier.mockResolvedValue([
        config(FetchStrategyKind.HTTP_PLAIN, 10),
        config(FetchStrategyKind.HEADLESS_BROWSER, 30),
      ]);
      adapter(FetchStrategyKind.HTTP_PLAIN, page({ httpStatus: 401, content: 'Unauthorized' }));
      const headless = adapter(FetchStrategyKind.HEADLESS_BROWSER, page());

      await expect(
        orchestrator.fetchWithEscalation(
          { url: 'https://example.com/' },
          { renderHint: FetchRenderHint.JS },
        ),
      ).rejects.toBeInstanceOf(FetchEscalationError);
      expect(headless.fetchPage).not.toHaveBeenCalled();
    });
  });

  it('honours the excludeKinds and initialSignals options', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.HTTP_PLAIN, 10),
      config(FetchStrategyKind.ARCHIVE_SNAPSHOT, 80),
    ]);
    const plain = adapter(FetchStrategyKind.HTTP_PLAIN, page());
    adapter(FetchStrategyKind.ARCHIVE_SNAPSHOT, page());

    const escalation = await orchestrator.fetchWithEscalation(
      { url: 'https://example.com/' },
      { initialSignals: [BlockSignalKind.ROBOTS_UNREACHABLE] },
    );

    expect(plain.fetchPage).not.toHaveBeenCalled();
    expect(escalation.winningStrategy).toBe(FetchStrategyKind.ARCHIVE_SNAPSHOT);
  });

  it('never attempts more than the hard ceiling', async () => {
    const kinds = [
      FetchStrategyKind.OFFICIAL_API,
      FetchStrategyKind.HTTP_PLAIN,
      FetchStrategyKind.HTTP_TLS_IMPERSONATE,
      FetchStrategyKind.HEADLESS_BROWSER,
      FetchStrategyKind.CRAWL4AI,
      FetchStrategyKind.FIRECRAWL,
      FetchStrategyKind.READER_PROXY,
    ];
    configs.listEnabledByTier.mockResolvedValue(kinds.map((kind, index) => config(kind, index)));
    for (const kind of kinds) {
      adapter(kind, page({ httpStatus: 403, content: 'Forbidden' }));
    }

    const error = (await orchestrator
      .fetchWithEscalation({ url: 'https://example.com/' })
      .catch((caught: unknown) => caught)) as FetchEscalationError;

    expect(error.attempts).toHaveLength(FETCH_STRATEGY_MAX_ATTEMPTS);
  });

  it('stops starting attempts once the wall-clock budget is spent', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.HTTP_PLAIN, 10),
      config(FetchStrategyKind.HTTP_TLS_IMPERSONATE, 20),
    ]);
    const realNow = Date.now();
    const clock = vi.spyOn(Date, 'now');
    clock.mockReturnValue(realNow);
    const plain = adapter(FetchStrategyKind.HTTP_PLAIN);
    plain.fetchPage.mockImplementationOnce(async () => {
      clock.mockReturnValue(realNow + 59_500);
      return page({ httpStatus: 403, content: 'x' });
    });
    const tls = adapter(FetchStrategyKind.HTTP_TLS_IMPERSONATE, page());

    await expect(
      orchestrator.fetchWithEscalation({ url: 'https://example.com/' }),
    ).rejects.toBeInstanceOf(FetchEscalationError);
    expect(tls.fetchPage).not.toHaveBeenCalled();
  });

  it('clamps each attempt timeout to the remaining budget and the caller cap', async () => {
    configs.listEnabledByTier.mockResolvedValue([config(FetchStrategyKind.HTTP_PLAIN, 10)]);
    const plain = adapter(FetchStrategyKind.HTTP_PLAIN, page());

    await orchestrator.fetchWithEscalation({ url: 'https://example.com/', timeoutMs: 3_000 });

    expect(plain.fetchPage).toHaveBeenCalledWith(expect.objectContaining({ timeoutMs: 3_000 }));
  });

  it('passes each strategy its own publicConfig per call', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.READER_PROXY, 70, { baseUrl: 'https://reader.internal/' }),
    ]);
    const reader = adapter(FetchStrategyKind.READER_PROXY, page({ mimeType: 'text/markdown' }));

    await orchestrator.fetchWithEscalation({ url: 'https://example.com/' });

    expect(reader.fetchPage).toHaveBeenCalledWith(
      expect.objectContaining({ strategyConfig: { baseUrl: 'https://reader.internal/' } }),
    );
  });

  it('tries a recent, promotable host memory first', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.HTTP_PLAIN, 10),
      config(FetchStrategyKind.HTTP_TLS_IMPERSONATE, 20),
    ]);
    hostMemory.findByHost.mockResolvedValue({
      preferredKind: FetchStrategyKind.HTTP_TLS_IMPERSONATE,
      updatedAt: new Date(),
    });
    const plain = adapter(FetchStrategyKind.HTTP_PLAIN, page());
    adapter(FetchStrategyKind.HTTP_TLS_IMPERSONATE, page());

    const escalation = await orchestrator.fetchWithEscalation({ url: 'https://example.com/' });

    expect(escalation.winningStrategy).toBe(FetchStrategyKind.HTTP_TLS_IMPERSONATE);
    expect(plain.fetchPage).not.toHaveBeenCalled();
  });

  it('never promotes the archive, and ignores stale memory', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.HTTP_PLAIN, 10),
      config(FetchStrategyKind.ARCHIVE_SNAPSHOT, 80),
    ]);
    hostMemory.findByHost.mockResolvedValue({
      preferredKind: FetchStrategyKind.ARCHIVE_SNAPSHOT,
      updatedAt: new Date(),
    });
    adapter(FetchStrategyKind.HTTP_PLAIN, page());
    const archive = adapter(FetchStrategyKind.ARCHIVE_SNAPSHOT, page());

    const escalation = await orchestrator.fetchWithEscalation({ url: 'https://example.com/' });

    expect(escalation.winningStrategy).toBe(FetchStrategyKind.HTTP_PLAIN);
    expect(archive.fetchPage).not.toHaveBeenCalled();
  });

  it('waits its politeness turn only for tiers that touch the origin, with the crawl delay', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.HTTP_PLAIN, 10),
      config(FetchStrategyKind.ARCHIVE_SNAPSHOT, 80),
    ]);
    adapter(FetchStrategyKind.HTTP_PLAIN, page({ httpStatus: 404, content: 'gone' }));
    adapter(FetchStrategyKind.ARCHIVE_SNAPSHOT, page());

    await orchestrator.fetchWithEscalation(
      { url: 'https://example.com/' },
      { minHostIntervalMs: 5_000 },
    );

    expect(rateLimiter.waitForTurn).toHaveBeenCalledTimes(1);
    expect(rateLimiter.waitForTurn).toHaveBeenCalledWith('example.com', 5_000);
  });

  it('logs one fetch.served line naming the tier, without the query string', async () => {
    configs.listEnabledByTier.mockResolvedValue([config(FetchStrategyKind.HTTP_PLAIN, 10)]);
    adapter(FetchStrategyKind.HTTP_PLAIN, page());

    await orchestrator.fetchWithEscalation({ url: 'https://example.com/a?token=secret' });

    const lines = (logSpy.mock.calls as unknown[][]).map((call) => String(call[0]));
    const served = lines.find((line) => line.startsWith('fetch.served'));
    expect(served).toContain('kind=HTTP_PLAIN');
    expect(served).toContain('path=https://example.com/a');
    expect(lines.join('\n')).not.toContain('secret');
  });

  it('turns a thrown adapter error into an attempt and moves on', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.HTTP_PLAIN, 10),
      config(FetchStrategyKind.HTTP_TLS_IMPERSONATE, 20),
    ]);
    adapter(FetchStrategyKind.HTTP_PLAIN, new Error('socket hang up'));
    adapter(FetchStrategyKind.HTTP_TLS_IMPERSONATE, page());

    const escalation = await orchestrator.fetchWithEscalation({ url: 'https://example.com/' });

    expect(escalation.attempts[0]).toMatchObject({
      outcome: 'ERROR',
      errorMessage: 'socket hang up',
    });
  });

  it('goes on to the plain fetch when a stopped sidecar ranked first refuses the connection', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.FIRECRAWL, 10),
      config(FetchStrategyKind.HTTP_PLAIN, 10),
    ]);
    adapter(
      FetchStrategyKind.FIRECRAWL,
      new Error('fetch failed', { cause: new Error('connect ECONNREFUSED 10.213.82.3:3002') }),
    );
    adapter(FetchStrategyKind.HTTP_PLAIN, page());

    const outcome = await orchestrator.fetchWithEscalation({ url: 'https://example.com/' });

    expect(outcome.winningStrategy).toBe(FetchStrategyKind.HTTP_PLAIN);
    expect(outcome.attempts.map((attempt) => attempt.blockSignal)).toEqual([
      BlockSignalKind.UNKNOWN_ERROR,
      BlockSignalKind.NONE,
    ]);
  });

  it('skips an enabled kind with no registered adapter', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.CRAWL4AI, 40),
      config(FetchStrategyKind.HTTP_PLAIN, 10),
    ]);
    adapter(FetchStrategyKind.HTTP_PLAIN, page());

    const escalation = await orchestrator.fetchWithEscalation({ url: 'https://example.com/' });

    expect(escalation.winningStrategy).toBe(FetchStrategyKind.HTTP_PLAIN);
  });

  it('tries no other tier once a redirect led to a blocked site', async () => {
    configs.listEnabledByTier.mockResolvedValue([
      config(FetchStrategyKind.HTTP_PLAIN, 10),
      config(FetchStrategyKind.CRAWL4AI, 40),
    ]);
    const refusal = new BusinessException('blocked', ResearchErrorCode.DOMAIN_BLOCKED);
    adapter(FetchStrategyKind.HTTP_PLAIN, refusal);
    const next = adapter(FetchStrategyKind.CRAWL4AI, page());

    await expect(orchestrator.fetchWithEscalation({ url: 'https://example.com/' })).rejects.toBe(
      refusal,
    );
    expect(next.fetchPage).not.toHaveBeenCalled();
  });
});
