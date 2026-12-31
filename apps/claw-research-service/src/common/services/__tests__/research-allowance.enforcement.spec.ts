import { type Mock, vi } from 'vitest';

import { AppConfig } from '../../../app/config/app.config';
import { FetchService } from '../../../modules/fetch/services/fetch.service';
import { RobotsOutcome } from '../../../modules/fetch/enums/robots-outcome.enum';
import { PlatformSearchService } from '../../../modules/platforms/services/platform-search.service';
import { SearchExecutionService } from '../../../modules/search/services/search-execution.service';
import { SearchProviderHealthService } from '../../../modules/search/services/search-provider-health.service';
import { PlatformApiKind } from '../../../generated/prisma';
import {
  SEARCH_BREAKER_COOLDOWN_MS,
  SEARCH_BREAKER_FAILURE_THRESHOLD,
} from '../../constants/search.constants';
import { ResearchErrorCode } from '../../enums/research-error-code.enum';
import { SearchProviderKind } from '../../enums/search-provider-kind.enum';
import { ResearchUsageLease } from '../../utilities/research-usage-lease.utility';
import { ResearchUsageService } from '../research-usage.service';
import { createFeatureLedgerFake } from './support/feature-ledger.fake';
import { UNLIMITED_DAILY_BUDGET } from '../../../modules/search/services/__tests__/support/unlimited-daily-budget';

vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: vi.fn() } }));

/**
 * A plan's LIMITED WEB_SEARCH / WEB_FETCH allowance refuses the work, and a run
 * that delivered nothing costs nothing. The real ResearchUsageService talks to a
 * fake of auth-service's ledger.
 */
describe('research allowance enforcement', () => {
  const REFUSAL = { code: ResearchErrorCode.PLAN_FEATURE_DISABLED, status: 403 };

  const fetchWorld = (limits: Record<string, number>) => {
    const ledger = createFeatureLedgerFake(limits);
    const orchestrator = {
      fetchWithEscalation: vi.fn(async () => ({
        result: {
          url: 'https://example.com/a',
          finalUrl: 'https://example.com/a',
          httpStatus: 200,
          mimeType: 'text/html',
          title: 'A',
          content: 'body',
          links: [],
          byteSize: 4,
          cacheHit: false,
          latencyMs: 1,
        },
      })),
    };
    let jobs = 0;
    const jobRepository = {
      create: vi.fn(async () => ({ id: `job-${String((jobs += 1))}` })),
      update: vi.fn(async () => ({})),
    };
    const cache = { findByKey: vi.fn(async () => null), upsert: vi.fn(async () => ({})) };
    const service = new FetchService(
      orchestrator as never,
      {
        evaluate: vi.fn(async () => ({
          outcome: RobotsOutcome.ALLOWED,
          robotsUrl: 'https://example.com/robots.txt',
          crawlDelayMs: null,
        })),
      } as never,
      jobRepository as never,
      cache as never,
      new ResearchUsageService(ledger.adapter as never),
    );
    const fetch = () => service.fetchPage('user-1', { url: 'https://example.com/a' });
    return { ledger, orchestrator, jobRepository, cache, fetch };
  };

  const providers = (kinds: SearchProviderKind[]) =>
    kinds.map((kind) => ({
      id: `id-${kind}`,
      name: kind,
      kind,
      enabled: true,
      status: 'ACTIVE',
      allowlistDomains: [],
      blocklistDomains: [],
      baseUrl: 'https://api.example.com',
      priority: 1,
      timeoutMs: 5000,
    }));

  const searchWorld = (
    limits: Record<string, number>,
    kinds: SearchProviderKind[],
    failing: SearchProviderKind[] = [],
  ) => {
    const ledger = createFeatureLedgerFake(limits);
    const networkCalls: Mock = vi.fn();
    const adapterFactory = {
      getAdapter: (kind: SearchProviderKind) => ({
        search: async (_request: unknown, context: { onNetworkCall?: () => Promise<void> }) => {
          await context.onNetworkCall?.();
          networkCalls(kind);
          if (failing.includes(kind)) throw new Error(`${kind} search failed: HTTP 500`);
          return {
            results: [
              {
                id: kind,
                title: 'Doc',
                url: `https://${kind.toLowerCase()}.example/doc`,
                snippet: 's',
                publishedAt: null,
                freshness: null,
                score: 1,
                providerKind: kind,
              },
            ],
            latencyMs: 1,
          };
        },
      }),
    };
    const health = new SearchProviderHealthService();
    const service = new SearchExecutionService(
      { findEnabled: vi.fn(async () => providers(kinds)) } as never,
      {
        create: vi.fn(async () => ({ id: 'run-1', userId: 'user-1', providerId: 'x' })),
        update: vi.fn(async () => ({})),
      } as never,
      { buildContext: vi.fn(async () => ({ credentials: {}, timeoutMs: 5000 })) } as never,
      adapterFactory as never,
      new ResearchUsageService(ledger.adapter as never),
      health,
      { read: vi.fn(async () => null), write: vi.fn(async () => {}) } as never,
      undefined,
      undefined,
      undefined,
      undefined,
      UNLIMITED_DAILY_BUDGET,
    );
    const search = () => service.execute('user-1', { query: 'q' });
    return { ledger, networkCalls, health, search };
  };

  beforeEach(() => {
    (AppConfig.get as Mock).mockReturnValue({
      RESEARCH_DOMAIN_ALLOWLIST: [],
      RESEARCH_DOMAIN_BLOCKLIST: [],
      RESEARCH_HEADLESS_RENDER_ENABLED: true,
    });
  });

  describe('WEB_FETCH', () => {
    it('refuses the fetch past the limit, before anything is fetched', async () => {
      const world = fetchWorld({ WEB_FETCH: 1 });
      await world.fetch();

      await expect(world.fetch()).rejects.toMatchObject(REFUSAL);

      expect(world.orchestrator.fetchWithEscalation).toHaveBeenCalledTimes(1);
      expect(world.ledger.used('WEB_FETCH')).toBe(1);
      expect(world.jobRepository.update).toHaveBeenLastCalledWith(
        'job-2',
        expect.objectContaining({ status: 'FAILED' }),
      );
    });

    it('admits exactly the limit when fetches run at once', async () => {
      const world = fetchWorld({ WEB_FETCH: 2 });

      const results = await Promise.allSettled(Array.from({ length: 6 }, () => world.fetch()));

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(2);
      expect(world.orchestrator.fetchWithEscalation).toHaveBeenCalledTimes(2);
    });

    it('does not consume allowance for a fetch that failed', async () => {
      const world = fetchWorld({ WEB_FETCH: 1 });
      world.orchestrator.fetchWithEscalation.mockRejectedValueOnce(new Error('network down'));

      await expect(world.fetch()).rejects.toMatchObject({ code: ResearchErrorCode.FETCH_FAILED });

      expect(world.ledger.used('WEB_FETCH')).toBe(0);
      await expect(world.fetch()).resolves.toMatchObject({ httpStatus: 200 });
    });

    it('does not consume allowance when storing the fetched page failed', async () => {
      const world = fetchWorld({ WEB_FETCH: 1 });
      world.cache.upsert.mockRejectedValueOnce(new Error('database down'));

      await expect(world.fetch()).rejects.toBeDefined();

      expect(world.ledger.used('WEB_FETCH')).toBe(0);
    });

    it('spends one unit on a delivered page and leaves nothing held', async () => {
      const world = fetchWorld({ WEB_FETCH: 5 });

      await world.fetch();

      expect(world.ledger.used('WEB_FETCH')).toBe(1);
      expect(world.ledger.held()).toBe(0);
    });

    it('lets the fetch run when auth-service cannot answer', async () => {
      const world = fetchWorld({ WEB_FETCH: 0 });
      world.ledger.adapter.reserveFeatureUsage = vi.fn(async () => {
        throw new Error('auth unavailable');
      });

      await expect(world.fetch()).resolves.toMatchObject({ httpStatus: 200 });
    });
  });

  describe('units held for a call', () => {
    it('gives back a unit that arrives after the call was settled, and sends nothing', async () => {
      const ledger = createFeatureLedgerFake({ WEB_SEARCH: 5 });
      const lease = new ResearchUsageLease(
        new ResearchUsageService(ledger.adapter as never),
        'user-1',
        'WEB_SEARCH',
        'run-1:provider-1',
      );
      const late = lease.take();
      await lease.settle('CONSUME');

      await expect(late).rejects.toThrow('research.usage.call_already_settled');
      expect(ledger.used('WEB_SEARCH')).toBe(0);
    });

    it('does not read an unrecognised auth answer as allowed', async () => {
      const usage = new ResearchUsageService({
        reserveFeatureUsage: vi.fn(async () => ({ unexpected: true })),
      } as never);

      await expect(usage.reserve('user-1', 'WEB_FETCH', 'job-1')).rejects.toMatchObject({
        code: ResearchErrorCode.ENTITLEMENTS_UNAVAILABLE,
        status: 503,
      });
    });
  });

  describe('WEB_SEARCH', () => {
    const two = [SearchProviderKind.EXA, SearchProviderKind.BRAVE];

    it('refuses the search when the allowance is spent, calling no provider', async () => {
      const world = searchWorld({ WEB_SEARCH: 0 }, two);

      await expect(world.search()).rejects.toMatchObject(REFUSAL);

      expect(world.networkCalls).not.toHaveBeenCalled();
    });

    it('never trips a provider breaker on a plan refusal', async () => {
      const world = searchWorld({ WEB_SEARCH: 0 }, two);

      for (let attempt = 0; attempt <= SEARCH_BREAKER_FAILURE_THRESHOLD; attempt += 1) {
        await world.search().catch(() => {});
      }

      expect(world.health.isOpen('id-EXA')).toBe(false);
      expect(world.health.isOpen('id-BRAVE')).toBe(false);
    });

    it('gives back a half-open probe the plan refused, so the provider can be tried again', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const world = searchWorld({ WEB_SEARCH: 0 }, two);
      for (let failure = 0; failure < SEARCH_BREAKER_FAILURE_THRESHOLD; failure += 1) {
        world.health.recordFailure('id-EXA');
      }
      vi.setSystemTime(Date.now() + SEARCH_BREAKER_COOLDOWN_MS + 1);

      await expect(world.search()).rejects.toMatchObject(REFUSAL);

      expect(world.health.allow('id-EXA')).toBe(true);
      vi.useRealTimers();
    });

    it('calls only as many providers as the allowance covers', async () => {
      const world = searchWorld({ WEB_SEARCH: 1 }, two);

      const result = await world.search();

      expect(world.networkCalls).toHaveBeenCalledTimes(1);
      expect(result.results).toHaveLength(1);
      expect(result.searchRequestCount).toBe(1);
      expect(world.ledger.used('WEB_SEARCH')).toBe(1);
    });

    it('does not consume allowance for a provider that failed', async () => {
      const world = searchWorld({ WEB_SEARCH: 5 }, two, [SearchProviderKind.BRAVE]);

      await world.search();

      expect(world.ledger.used('WEB_SEARCH')).toBe(1);
      expect(world.ledger.held()).toBe(0);
    });

    it('consumes nothing when every provider failed', async () => {
      const world = searchWorld({ WEB_SEARCH: 5 }, two, two);

      await expect(world.search()).rejects.toMatchObject({ code: ResearchErrorCode.SEARCH_FAILED });

      expect(world.ledger.used('WEB_SEARCH')).toBe(0);
    });

    const platform = {
      id: 'p',
      slug: 'openalex',
      name: 'OpenAlex',
      apiKind: PlatformApiKind.OPENALEX,
      category: 'ACADEMIC',
      domains: ['openalex.org'],
      maxResults: 3,
      timeoutMs: 2000,
    };

    const platformWorld = (limit: number, fails: boolean) => {
      const ledger = createFeatureLedgerFake({ WEB_SEARCH: limit });
      const sent: Mock = vi.fn();
      const service = new PlatformSearchService(
        {} as never,
        {
          getAdapter: () => ({
            search: async (_r: unknown, context: { onNetworkCall?: () => Promise<void> }) => {
              await context.onNetworkCall?.();
              sent();
              if (fails) throw new Error('API answered HTTP 500');
              return [];
            },
          }),
        } as never,
        new ResearchUsageService(ledger.adapter as never),
      );
      const run = () => service.runApiPlatforms('user-1', [platform as never], 'q', []);
      return { ledger, sent, run };
    };

    it('refuses an official platform call past the limit', async () => {
      const world = platformWorld(0, false);

      const [outcome] = await world.run();

      expect(outcome).toMatchObject({
        ok: false,
        errorCode: ResearchErrorCode.PLAN_FEATURE_DISABLED,
      });
      expect(world.sent).not.toHaveBeenCalled();
    });

    it('does not consume allowance for a failed platform call', async () => {
      const world = platformWorld(1, true);

      await world.run();

      expect(world.ledger.used('WEB_SEARCH')).toBe(0);
      expect(world.ledger.held()).toBe(0);
    });
  });
});
