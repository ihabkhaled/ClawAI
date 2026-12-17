import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountDeletionConsumer } from '../../modules/account-deletion/consumers/account-deletion.consumer';
import { FetchStrategyBootstrapService } from '../../modules/fetch/services/fetch-strategy-bootstrap.service';
import { FetchStrategyKind } from '../../generated/prisma';
import { strategyDefaultsFor } from '../../modules/fetch/utilities/strategy-defaults.utility';
import { ResearchGovernanceBootstrapService } from '../../modules/governance/services/research-governance-bootstrap.service';
import { ResearchPlatformBootstrapService } from '../../modules/platforms/services/research-platform-bootstrap.service';
import { ResearchSourceRetentionService } from '../../modules/research/services/research-source-retention.service';
import { RuntimeCrawlBootstrapService } from '../../modules/runtime-crawl/services/runtime-crawl-bootstrap.service';
import { RuntimeCrawlRetentionService } from '../../modules/runtime-crawl/services/runtime-crawl-retention.service';
import { SearchProviderBootstrapService } from '../../modules/search/services/search-provider-bootstrap.service';

/**
 * A stand-in for a repository or reader: every method exists, answers nothing, and is remembered. `touched()`
 * says whether the code under test reached for it at all, which is what a role gate decides.
 */
function probe() {
  const touched = new Set<string>();
  const target = {} as Record<string, unknown>;
  const proxy = new Proxy(target, {
    get(_object, name) {
      if (typeof name !== 'string' || name === 'then') {
        return;
      }
      touched.add(name);
      return vi.fn(async () => {});
    },
  });
  return { proxy, touched: () => touched.size > 0 };
}

type Case = {
  name: string;
  /** Builds the service over probes; `start` runs its boot hook; `stop` cleans a timer. */
  make: (dep: ReturnType<typeof probe>) => { start: () => unknown; stop?: () => unknown };
};

const CASES: Case[] = [
  {
    name: 'platform seed',
    make: (dep) => {
      const service = new ResearchPlatformBootstrapService(dep.proxy as never);
      return { start: () => service.onModuleInit() };
    },
  },
  {
    name: 'search provider seed',
    make: (dep) => {
      const service = new SearchProviderBootstrapService(dep.proxy as never);
      return { start: () => service.onModuleInit() };
    },
  },
  {
    name: 'fetch strategy seed',
    make: (dep) => {
      const service = new FetchStrategyBootstrapService(dep.proxy as never);
      return { start: () => service.onModuleInit() };
    },
  },
  {
    name: 'stale runtime crawl sweep',
    make: (dep) => {
      const service = new RuntimeCrawlBootstrapService(
        { get: async () => ({ runTimeoutSeconds: 60 }) } as never,
        dep.proxy as never,
      );
      return { start: () => service.onModuleInit() };
    },
  },
  {
    name: 'runtime crawl retention sweep',
    make: (dep) => {
      const service = new RuntimeCrawlRetentionService(
        { get: async () => ({ retentionDays: 7 }) } as never,
        dep.proxy as never,
      );
      return { start: () => service.onModuleInit(), stop: () => service.onModuleDestroy() };
    },
  },
  {
    name: 'governance seed and cost sweep',
    make: (dep) => {
      const service = new ResearchGovernanceBootstrapService(
        dep.proxy as never,
        dep.proxy as never,
      );
      return {
        start: () => service.onApplicationBootstrap(),
        stop: () => service.onModuleDestroy(),
      };
    },
  },
  {
    name: 'research source retention sweep',
    make: (dep) => {
      const service = new ResearchSourceRetentionService(
        dep.proxy as never,
        { get: () => 30 } as never,
      );
      return { start: () => service.onModuleInit(), stop: () => service.onModuleDestroy() };
    },
  },
  {
    name: 'user.deleted consumer',
    make: (dep) => {
      const service = new AccountDeletionConsumer(dep.proxy as never, {} as never);
      return { start: () => service.onModuleInit() };
    },
  },
];

describe('loops that belong to the API role', () => {
  const previous = process.env['RESEARCH_ROLE'];

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    if (previous === undefined) {
      delete process.env['RESEARCH_ROLE'];
    } else {
      process.env['RESEARCH_ROLE'] = previous;
    }
  });

  describe.each(CASES)('$name', ({ make }) => {
    it.each(['api', 'all'])('runs in the %s role', async (role) => {
      process.env['RESEARCH_ROLE'] = role;
      const dep = probe();
      const loop = make(dep);
      await Promise.resolve(loop.start()).catch(() => {});
      await vi.advanceTimersByTimeAsync(0);
      expect(dep.touched()).toBe(true);
      loop.stop?.();
    });

    it('does nothing in the worker role', async () => {
      process.env['RESEARCH_ROLE'] = 'worker';
      const dep = probe();
      const loop = make(dep);
      await Promise.resolve(loop.start());
      await vi.advanceTimersByTimeAsync(0);
      expect(dep.touched()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
      loop.stop?.();
    });
  });
});

describe('strategyDefaultsFor', () => {
  it('has a default for every fetch strategy kind it is asked about', () => {
    for (const kind of Object.values(FetchStrategyKind)) {
      expect(strategyDefaultsFor(kind)).toMatchObject({ enabled: expect.any(Boolean) });
    }
  });

  it('refuses a kind that has no default', () => {
    expect(() => strategyDefaultsFor('NOT_A_KIND' as never)).toThrow(
      'No default for fetch strategy',
    );
  });
});
