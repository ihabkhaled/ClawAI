import { describe, expect, it, vi } from 'vitest';

import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { PaidExpansionBudget } from '../../utilities/paid-expansion-budget.utility';
import { SearchExecutionService } from '../search-execution.service';
import { SearchProviderHealthService } from '../search-provider-health.service';
import type { CachedSettingsReader } from '@claw/shared-settings';
import type { SearchAdapterContext, SearchRequest } from '../../types/search.types';
import { UNLIMITED_DAILY_BUDGET } from './support/unlimited-daily-budget';

const row = (kind: SearchProviderKind, publicConfig: Record<string, unknown> = {}) => ({
  id: `p-${kind}`,
  name: `P-${kind}`,
  kind,
  enabled: true,
  status: 'ACTIVE',
  allowlistDomains: [],
  blocklistDomains: [],
  baseUrl: 'https://x.example',
  priority: 1,
  timeoutMs: 5_000,
  publicConfig,
});

const FOUR = [
  row(SearchProviderKind.EXA),
  row(SearchProviderKind.TAVILY),
  row(SearchProviderKind.BRAVE),
  row(SearchProviderKind.OLLAMA_WEB),
];

/** Every provider answers with `perProvider` distinct pages of its own; the asks it received are recorded. */
function build(rows: ReturnType<typeof row>[], reader?: CachedSettingsReader, perProvider = 8) {
  const asked: Array<{ kind: string; query: string; maxResults: number }> = [];
  const service = new SearchExecutionService(
    { findEnabled: vi.fn(async () => rows), findById: vi.fn() } as never,
    {
      create: vi.fn(async () => ({ id: 'run-1', userId: 'u1', providerId: rows[0]?.id })),
      update: vi.fn(async () => ({})),
    } as never,
    {
      buildContext: vi.fn(() => ({
        baseUrl: '',
        credentials: {},
        publicConfig: {},
        timeoutMs: 5000,
      })),
    } as never,
    {
      getAdapter: vi.fn((kind: string) => ({
        search: async (request: SearchRequest, context: SearchAdapterContext) => {
          asked.push({ kind, query: request.query, maxResults: request.maxResults });
          await context.onNetworkCall?.();
          return {
            results: Array.from({ length: perProvider }, (_, index) => ({
              id: `${kind}-${String(index)}`,
              title: 't',
              url: `https://${kind.toLowerCase()}.example/${String(index)}`,
              snippet: null,
              publishedAt: null,
              freshness: null,
              score: 1,
              providerKind: kind as SearchProviderKind,
            })),
            latencyMs: 1,
          };
        },
      })),
    } as never,
    { reserve: vi.fn(async () => null), settle: vi.fn(async () => {}) } as never,
    new SearchProviderHealthService(),
    { read: vi.fn(async () => null), write: vi.fn(async () => {}) } as never,
    undefined,
    undefined,
    reader,
    undefined,
    UNLIMITED_DAILY_BUDGET,
  );
  return { service, asked };
}

describe('merged results cap (research.search.mergedResultsCap)', () => {
  it('keeps 16 merged hits from 4 providers that each answered 8 (it used to cut to the 8 asked)', async () => {
    const { service } = build(FOUR);
    const result = await service.executeCached('u1', { query: 'q', maxResults: 8 }, false);
    expect(result.results).toHaveLength(16);
  });

  it('a change takes effect: 24 when the registry says 24, and the default again after a reset', async () => {
    const rows = [storedRow('research.search.mergedResultsCap', '24')];
    const reader = await createLoadedSettingsReader(async () => rows);
    const { service } = build(FOUR, reader);
    expect(
      (await service.executeCached('u1', { query: 'q', maxResults: 8 }, false)).results,
    ).toHaveLength(24);
    rows.length = 0;
    await reader.refresh();
    expect(
      (await service.executeCached('u1', { query: 'q', maxResults: 8 }, false)).results,
    ).toHaveLength(16);
  });

  it('never returns fewer than the caller asked for', async () => {
    const { service } = build(FOUR);
    const result = await service.executeCached('u1', { query: 'q', maxResults: 25 }, false);
    expect(result.results).toHaveLength(25);
  });

  it('leaves the plain search route alone: execute() still cuts to the caller number', async () => {
    const { service } = build(FOUR);
    const result = await service.execute('u1', { query: 'q', maxResults: 8 });
    expect(result.results).toHaveLength(8);
  });

  it('one provider (explicit pick) is not padded: it returns what it answered', async () => {
    const { service } = build([row(SearchProviderKind.EXA)], undefined, 8);
    const result = await service.executeCached('u1', { query: 'q', maxResults: 8 }, false);
    expect(result.results).toHaveLength(8);
  });
});

describe('each provider is asked no more than its own maximum', () => {
  it('Ollama web search 10, Brave and Tavily 20, Exa the full 25', async () => {
    const { service, asked } = build(FOUR);
    await service.executeCached('u1', { query: 'q', maxResults: 25 }, false);
    const byKind = new Map(asked.map((call) => [call.kind, call.maxResults]));
    expect(byKind.get('OLLAMA_WEB')).toBe(10);
    expect(byKind.get('BRAVE')).toBe(20);
    expect(byKind.get('TAVILY')).toBe(20);
    expect(byKind.get('EXA')).toBe(25);
  });
});

describe('paid expansion (research.search.paidExpansionMaxPerRun)', () => {
  const rows = [
    row(SearchProviderKind.EXA),
    row(SearchProviderKind.FIRECRAWL),
    row(SearchProviderKind.TAVILY),
    row(SearchProviderKind.OLLAMA_WEB),
  ];
  const kindsOf = (asked: Array<{ kind: string }>): string[] =>
    asked.map((call) => call.kind).sort();

  it('without a budget only the expansion providers answer an extra query (as before)', async () => {
    const { service, asked } = build(rows);
    await service.executeExpansion('u1', { query: 'extra' }, false);
    expect(kindsOf(asked)).toEqual(['OLLAMA_WEB']);
  });

  it('Exa and Firecrawl answer exactly 2 extra queries a run, then fall back to the cost rule', async () => {
    const { service, asked } = build(rows);
    const paid = new PaidExpansionBudget(2);
    for (const query of ['one', 'two', 'three', 'four']) {
      await service.executeExpansion('u1', { query }, false, undefined, paid);
    }
    expect(asked.filter((call) => call.kind === 'EXA').map((call) => call.query)).toEqual([
      'one',
      'two',
    ]);
    expect(asked.filter((call) => call.kind === 'FIRECRAWL')).toHaveLength(2);
    expect(asked.filter((call) => call.kind === 'TAVILY')).toHaveLength(0);
    expect(asked.filter((call) => call.kind === 'OLLAMA_WEB')).toHaveLength(4);
  });

  it('a budget of 0 keeps both paid providers to the primary query', async () => {
    const { service, asked } = build(rows);
    await service.executeExpansion(
      'u1',
      { query: 'extra' },
      false,
      undefined,
      new PaidExpansionBudget(0),
    );
    expect(kindsOf(asked)).toEqual(['OLLAMA_WEB']);
  });

  it('a provider whose publicConfig.expansion is false is never asked, whatever the budget', async () => {
    const { service, asked } = build([
      row(SearchProviderKind.EXA, { expansion: false }),
      row(SearchProviderKind.OLLAMA_WEB),
    ]);
    await service.executeExpansion(
      'u1',
      { query: 'extra' },
      false,
      undefined,
      new PaidExpansionBudget(4),
    );
    expect(kindsOf(asked)).toEqual(['OLLAMA_WEB']);
  });

  it('tracks each provider on its own turns', () => {
    const budget = new PaidExpansionBudget(1);
    expect(budget.tryTake('a')).toBe(true);
    expect(budget.tryTake('a')).toBe(false);
    expect(budget.tryTake('b')).toBe(true);
    expect(budget.takenBy('a')).toBe(1);
  });
});

describe('the search ceiling is a setting (research.search.autoCeilingMs)', () => {
  it('bounds a provider by its own timeout or the registry ceiling, whichever is lower', async () => {
    const reader = await createLoadedSettingsReader(async () => [
      storedRow('research.search.autoCeilingMs', '8000'),
    ]);
    const { service } = build([row(SearchProviderKind.OLLAMA_WEB)], reader);
    const bound = (
      service as unknown as { boundFor: (p: { timeoutMs: number }) => number }
    ).boundFor.bind(service);
    expect(bound({ timeoutMs: 15_000 })).toBe(8_000);
    expect(bound({ timeoutMs: 3_000 })).toBe(3_000);
    const defaults = build([row(SearchProviderKind.OLLAMA_WEB)]).service as unknown as {
      boundFor: (p: { timeoutMs: number }) => number;
    };
    expect(defaults.boundFor({ timeoutMs: 30_000 })).toBe(20_000);
  });
});
