import { HttpStatus } from '@nestjs/common';
import { type Mock, vi } from 'vitest';

import { ResearchErrorCode } from '../../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../../common/errors/business.exception';
import { ResearchRunStatus } from '../../../../common/enums/research-run-status.enum';
import { ResearchWorkflowKind } from '../../../../common/enums/research-workflow-kind.enum';
import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { SearchProviderRunStatus } from '../../../../common/enums/search-provider-run-status.enum';
import { SearchExecutionService } from '../../../search/services/search-execution.service';
import { SearchProviderHealthService } from '../../../search/services/search-provider-health.service';
import { MultiQuerySearchManager } from '../multi-query-search.manager';
import { ResearchManager } from '../research.manager';
import type { SearchAdapterFactory } from '../../../search/adapters/search-adapter.factory';
import type { SearchProviderRepository } from '../../../search/repositories/search-provider.repository';
import type { SearchRunRepository } from '../../../search/repositories/search-run.repository';
import type { SearchProviderService } from '../../../search/services/search-provider.service';
import type { SearchAdapterContext } from '../../../search/types/search.types';
import type { ResearchEvidenceStoreService } from '../../services/research-evidence-store.service';
import type { FetchService } from '../../../fetch/services/fetch.service';
import type { ScrapeService } from '../../../scrape/services/scrape.service';
import type { ResearchRunRepository } from '../../repositories/research-run.repository';
import type { ResearchUsageService } from '../../../../common/services/research-usage.service';
import type { SiteAuditManager } from '../site-audit.manager';
import type { SiteCrawlManager } from '../site-crawl.manager';
import { UNLIMITED_DAILY_BUDGET } from '../../../search/services/__tests__/support/unlimited-daily-budget';

/**
 * Wave 7, D1. The Ollama web search provider times out (10 s on the local one: seen twice on live
 * runs, "failed the whole run"). A provider that never answers is one recorded provider failure:
 * the run keeps whatever else answered (another provider, a page the user linked, an expansion),
 * says so in `warnings` with fixed text, asks that provider once, and only fails when nothing at
 * all produced evidence. Real SearchExecutionService, real ResearchManager, a fake adapter that
 * never answers.
 */
const PASTED = 'https://news.example.org/story';
const OLLAMA_HUNG_WARNING =
  'Provider Ollama Web did not answer in time and was left out of this search.';
const SEARCH_TIMED_OUT_WARNING =
  'The web search did not answer in time (a search provider timed out); the run continued without search results.';

function provider(kind: SearchProviderKind, name: string, timeoutMs = 120) {
  return {
    id: `id-${kind}`,
    name,
    kind,
    enabled: true,
    status: 'ACTIVE',
    allowlistDomains: [],
    blocklistDomains: [],
    baseUrl: 'https://search.example',
    priority: 1,
    timeoutMs,
  };
}

const hit = (url: string, kind: SearchProviderKind) => ({
  id: url,
  title: 'Doc',
  url,
  snippet: 'Snippet',
  publishedAt: null,
  freshness: null,
  score: 0.8,
  providerKind: kind,
});

describe('a search provider that never answers (Ollama web search timeout)', () => {
  let runs: { create: Mock; update: Mock };
  let enabled: Mock;
  let calls: Record<string, number>;
  let fetchPage: Mock;
  let manager: ResearchManager;

  /** Fake adapters by kind: `never` hangs forever, otherwise one result. */
  const install = (hung: readonly SearchProviderKind[]): void => {
    (adapterFactory.getAdapter as Mock).mockImplementation((kind: SearchProviderKind) => ({
      search: vi.fn(async (_request: unknown, context: SearchAdapterContext) => {
        calls[kind] = (calls[kind] ?? 0) + 1;
        await context.onNetworkCall?.();
        if (hung.includes(kind)) {
          return new Promise(() => {});
        }
        return { results: [hit(`https://${kind.toLowerCase()}.example/doc`, kind)], latencyMs: 1 };
      }),
    }));
  };

  const adapterFactory = { getAdapter: vi.fn() } as unknown as SearchAdapterFactory;

  const lastRun = () =>
    runs.update.mock.calls.at(-1)?.[1] as {
      status: ResearchRunStatus;
      errorMessage?: string;
      bundle?: { warnings?: string[]; items?: Array<{ url: string }> };
    };

  beforeEach(() => {
    calls = {};
    runs = {
      create: vi.fn(async () => ({ id: 'run-1' })),
      update: vi.fn(async (id: string, data: object) => ({ id, ...data })),
    };
    enabled = vi.fn();
    fetchPage = vi.fn(async (_userId: string, request: { url: string }) => ({
      url: request.url,
      finalUrl: request.url,
      httpStatus: 200,
      mimeType: 'text/html',
      title: 'Story',
      content: 'The linked story, read in full.',
      links: [],
      byteSize: 40,
      cacheHit: false,
      latencyMs: 3,
    }));
    const runRepository = {
      create: vi.fn(async () => ({ id: 'search-run-1', userId: 'u1', providerId: 'x' })),
      update: vi.fn(async () => ({})),
    };
    const search = new SearchExecutionService(
      { findById: vi.fn(), findEnabled: enabled } as unknown as SearchProviderRepository,
      runRepository as unknown as SearchRunRepository,
      {
        buildContext: vi.fn(async () => ({
          baseUrl: 'https://search.example',
          credentials: { apiKey: 'k' },
          publicConfig: {},
          timeoutMs: 5_000,
        })),
      } as unknown as SearchProviderService,
      adapterFactory,
      { reserve: vi.fn(async () => {}), settle: vi.fn(async () => {}) } as never,
      new SearchProviderHealthService(),
      { read: vi.fn(async () => null), write: vi.fn(async () => {}) } as never,
      undefined,
      undefined,
      undefined,
      undefined,
      UNLIMITED_DAILY_BUDGET,
    );
    manager = new ResearchManager(
      runs as unknown as ResearchRunRepository,
      search,
      { fetchPage } as unknown as FetchService,
      { extract: vi.fn() } as unknown as ScrapeService,
      {
        reserve: vi.fn(async () => 'hold'),
        settle: vi.fn(async () => {}),
      } as unknown as ResearchUsageService,
      { crawl: vi.fn(async () => []) } as unknown as SiteCrawlManager,
      { analyze: vi.fn(() => []) } as unknown as SiteAuditManager,
      new MultiQuerySearchManager(search, {} as never),
      {
        persistInBackground: vi.fn(),
        loadThreadSources: vi.fn(async () => []),
      } as unknown as ResearchEvidenceStoreService,
    );
  });

  it('keeps the page the user linked when the only provider times out, and says so', async () => {
    enabled.mockResolvedValue([provider(SearchProviderKind.OLLAMA_WEB, 'Ollama Web')]);
    install([SearchProviderKind.OLLAMA_WEB]);

    await manager.run('u1', {
      intent: `what does ${PASTED} say`,
      workflow: ResearchWorkflowKind.SEARCH_THEN_FETCH,
    });

    expect(lastRun().status).toBe(ResearchRunStatus.COMPLETED);
    expect(lastRun().bundle?.items?.map((item) => item.url)).toContain(PASTED);
    expect(lastRun().bundle?.warnings).toContain(SEARCH_TIMED_OUT_WARNING);
    // One call to the provider, never a second after the total failure (ADR-210).
    expect(calls[SearchProviderKind.OLLAMA_WEB]).toBe(1);
  });

  it('still fails the run when nothing at all answered (no other provider, no linked page)', async () => {
    enabled.mockResolvedValue([provider(SearchProviderKind.OLLAMA_WEB, 'Ollama Web')]);
    install([SearchProviderKind.OLLAMA_WEB]);

    await manager.run('u1', {
      intent: 'latest news about the harbour',
      workflow: ResearchWorkflowKind.SEARCH_ONLY,
    });

    expect(lastRun().status).toBe(ResearchRunStatus.FAILED);
    expect(lastRun().errorMessage).toMatch(/did not answer in time|timed out/u);
    expect(calls[SearchProviderKind.OLLAMA_WEB]).toBe(1);
  });

  it('answers from the other providers when Ollama web times out, with a fixed warning', async () => {
    enabled.mockResolvedValue([
      provider(SearchProviderKind.OLLAMA_WEB, 'Ollama Web'),
      provider(SearchProviderKind.BRAVE, 'Brave'),
    ]);
    install([SearchProviderKind.OLLAMA_WEB]);

    await manager.run('u1', {
      intent: 'latest news about the harbour',
      workflow: ResearchWorkflowKind.SEARCH_ONLY,
    });

    expect(lastRun().status).toBe(ResearchRunStatus.COMPLETED);
    expect(lastRun().bundle?.items?.map((item) => item.url)).toEqual(['https://brave.example/doc']);
    expect(lastRun().bundle?.warnings).toContain(OLLAMA_HUNG_WARNING);
    expect(calls[SearchProviderKind.OLLAMA_WEB]).toBe(1);
    expect(calls[SearchProviderKind.BRAVE]).toBe(1);
  });

  it('records the timeout as one TIMEOUT provider outcome, nothing more', async () => {
    enabled.mockResolvedValue([
      provider(SearchProviderKind.OLLAMA_WEB, 'Ollama Web'),
      provider(SearchProviderKind.BRAVE, 'Brave'),
    ]);
    install([SearchProviderKind.OLLAMA_WEB]);
    const search = (manager as unknown as { searchService: SearchExecutionService }).searchService;

    const result = await search.execute('u1', { query: 'harbour' });

    expect(result.providers.find((p) => p.kind === SearchProviderKind.OLLAMA_WEB)).toMatchObject({
      status: SearchProviderRunStatus.TIMEOUT,
      errorCode: ResearchErrorCode.SEARCH_TIMEOUT,
    });
    expect(result.results).toHaveLength(1);
  });

  describe('engine runs (expansion queries, depth)', () => {
    const failure = (status: SearchProviderRunStatus) =>
      new BusinessException(
        'research.search.execution_failed',
        ResearchErrorCode.SEARCH_FAILED,
        HttpStatus.BAD_GATEWAY,
        { providers: [{ name: 'Ollama Web', status }] },
      );

    function engineManager(
      primary: () => Promise<unknown>,
      expansion: () => Promise<unknown>,
    ): ResearchManager {
      const search = {
        executeCached: vi.fn(primary),
        executeExpansion: vi.fn(expansion),
        findGoogleProvider: vi.fn(async () => null),
      };
      return new ResearchManager(
        runs as unknown as ResearchRunRepository,
        search as unknown as SearchExecutionService,
        { fetchPage } as unknown as FetchService,
        { extract: vi.fn() } as unknown as ScrapeService,
        {
          reserve: vi.fn(async () => 'hold'),
          settle: vi.fn(async () => {}),
        } as unknown as ResearchUsageService,
        { crawl: vi.fn(async () => []) } as unknown as SiteCrawlManager,
        { analyze: vi.fn(() => []) } as unknown as SiteAuditManager,
        new MultiQuerySearchManager(search as unknown as SearchExecutionService, {} as never),
        {
          persistInBackground: vi.fn(),
          loadThreadSources: vi.fn(async () => []),
        } as unknown as ResearchEvidenceStoreService,
      );
    }

    const answered = {
      runId: 'r',
      providerId: 'p',
      providerName: 'Brave',
      providerKind: SearchProviderKind.BRAVE,
      selectionMode: 'auto',
      mode: 'AUTO_ALL',
      providers: [],
      fallbackUsed: false,
      attemptedProviders: ['Brave'],
      searchRequestCount: 1,
      query: 'q',
      results: [hit('https://brave.example/doc', SearchProviderKind.BRAVE)],
      latencyMs: 1,
      warnings: [],
    };

    it('keeps the expansion answers when the primary query timed out', async () => {
      const engine = engineManager(
        () => Promise.reject(failure(SearchProviderRunStatus.TIMEOUT)),
        () => Promise.resolve(answered),
      );

      await engine.run('u1', {
        intent: 'harbour closures',
        workflow: ResearchWorkflowKind.SEARCH_ONLY,
        queries: ['harbour closure notice'],
        depth: 2,
      } as never);

      expect(lastRun().status).toBe(ResearchRunStatus.COMPLETED);
      expect(lastRun().bundle?.items?.map((item) => item.url)).toContain(
        'https://brave.example/doc',
      );
      expect(lastRun().bundle?.warnings).toContain(SEARCH_TIMED_OUT_WARNING);
    });

    it('fails when the primary and every expansion produced nothing', async () => {
      const engine = engineManager(
        () => Promise.reject(failure(SearchProviderRunStatus.TIMEOUT)),
        () => Promise.resolve(null),
      );

      await engine.run('u1', {
        intent: 'harbour closures',
        workflow: ResearchWorkflowKind.SEARCH_ONLY,
        queries: ['harbour closure notice'],
        depth: 2,
      } as never);

      expect(lastRun().status).toBe(ResearchRunStatus.FAILED);
    });

    it('still lets a plan refusal end the run (it is not a provider failure)', async () => {
      const refusal = new BusinessException(
        'research.plan.feature_disabled',
        ResearchErrorCode.PLAN_FEATURE_DISABLED,
        HttpStatus.FORBIDDEN,
      );
      const engine = engineManager(
        () => Promise.reject(refusal),
        () => Promise.resolve(answered),
      );

      await engine.run('u1', {
        intent: 'harbour closures',
        workflow: ResearchWorkflowKind.SEARCH_ONLY,
        queries: ['harbour closure notice'],
        depth: 2,
      } as never);

      expect(lastRun().status).toBe(ResearchRunStatus.FAILED);
    });
  });
});
