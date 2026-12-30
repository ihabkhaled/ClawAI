import { describe, expect, it, vi } from 'vitest';

import { mappingOf } from '../../search/adapters/__tests__/support/generic-http.support';
import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { DeepJobEnginesManager } from '../managers/deep-job-engines.manager';
import { readDeepDiscoveryTunables } from '../utilities/deep-discovery-tunables.utility';
import type { SearchProvider } from '../../../generated/prisma';
import type { UnitCosts } from '../../governance/types/research-governance.types';
import { enginesOf } from '../utilities/deep-job-engines.utility';
import type { DeepJobEngine } from '../types/deep-discovery.types';

const engine = (id: string): DeepJobEngine =>
  ({ row: { id, name: id }, callPriceMicroUsd: 0 }) as unknown as DeepJobEngine;

const answerOf = (id: string) => ({
  cached: false,
  providers: [{}],
  searchRequestCount: 1,
  results: [
    {
      url: `https://${id}.example/a`,
      title: id,
      snippet: null,
      providerKind: 'X',
      publishedAt: null,
    },
  ],
});

function request(engines: DeepJobEngine[], pagesPerQuery: number) {
  return {
    userId: 'u',
    query: 'q',
    meta: undefined,
    weight: 1,
    engines,
    tunables: { ...readDeepDiscoveryTunables(), pagesPerQuery },
    pausedUntil: new Map<string, number>(),
    now: () => 1000,
  };
}

const limited = () =>
  new BusinessException('research.search.failed', ResearchErrorCode.SEARCH_FAILED, 502, {
    providers: [{ errorCode: ResearchErrorCode.PROVIDER_RATE_LIMITED }],
  });

describe('asking every engine row', () => {
  it('backs a rate-limited row off alone and still asks the others', async () => {
    const executeEnginePage = vi.fn(async (_user: string, _dto: unknown, row: { id: string }) => {
      if (row.id === 'a') {
        throw limited();
      }
      return answerOf(row.id);
    });
    const manager = new DeepJobEnginesManager({
      executeEnginePage,
      engineIsOpen: async () => false,
    } as never);
    const input = request([engine('a'), engine('b')], 1);

    const first = await manager.ask(input);
    const second = await manager.ask(input);

    expect(first.rateLimited).toBe(true);
    expect(first.answered).toBe(1);
    expect(first.hits.map((hit) => hit.url)).toEqual(['https://b.example/a']);
    // The paused row is not asked again inside its back-off; the other row is.
    expect(
      executeEnginePage.mock.calls.filter((call) => (call[2] as { id: string }).id === 'a'),
    ).toHaveLength(1);
    expect(second.answered).toBe(1);
  });

  it('skips a row whose breaker is open and records the page and position of every result', async () => {
    const executeEnginePage = vi.fn(async (_user: string, _dto: unknown, row: { id: string }) =>
      answerOf(row.id),
    );
    const manager = new DeepJobEnginesManager({
      executeEnginePage,
      engineIsOpen: async (id: string) => id === 'a',
    } as never);

    const answer = await manager.ask(request([engine('a'), engine('b')], 2));

    expect(
      executeEnginePage.mock.calls.every((call) => (call[2] as { id: string }).id === 'b'),
    ).toBe(true);
    expect(answer.hits[0]).toMatchObject({ rankPage: 1, rankPosition: 1 });
  });
});

describe('booking a priced row (2026-12-30: every Serpent call was booked twice)', () => {
  const serpent = (style: string): SearchProvider =>
    ({
      id: 's',
      name: 'Serpent',
      kind: 'GENERIC_HTTP',
      costMicroUsdPerCall: 600,
      encryptedSecret: 'x',
      publicConfig: {
        mapping: mappingOf({ paging: { style, param: 'pages', perPage: 20, maxPages: 3 } }),
      },
    }) as unknown as SearchProvider;
  const prices = { search: {} } as unknown as UnitCosts;

  const run = async (style: string) => {
    const executeEnginePage = vi.fn(async () =>
      answerOf(String(executeEnginePage.mock.calls.length)),
    );
    const recordCost = vi.fn();
    const manager = new DeepJobEnginesManager(
      { executeEnginePage, engineIsOpen: async () => false } as never,
      undefined,
      { recordCost } as never,
    );
    await manager.ask(request(enginesOf([serpent(style)], prices), 2));
    return { executeEnginePage, recordCost };
  };

  it('books nothing on top of the row price the search service already booked', async () => {
    const { recordCost } = await run('PAGE');

    expect(recordCost).not.toHaveBeenCalled();
  });

  it('asks a row that cannot go deeper for one page only', async () => {
    const { executeEnginePage } = await run('PAGES_IN_ONE_CALL');

    expect(executeEnginePage).toHaveBeenCalledTimes(1);
  });
});
