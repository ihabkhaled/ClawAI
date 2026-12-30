import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { DeepJobEnginesManager } from '../managers/deep-job-engines.manager';
import { readDeepDiscoveryTunables } from '../utilities/deep-discovery-tunables.utility';
import type { SearchExecutionService } from '../../search/services/search-execution.service';
import type { DeepJobEngine } from '../types/deep-discovery.types';

const engine = (id: string): DeepJobEngine =>
  ({
    row: { id, name: id, kind: SearchProviderKind.SEARXNG },
    callPriceMicroUsd: 0,
    bookedPriceMicroUsd: 0,
    priced: true,
  }) as unknown as DeepJobEngine;

/** A manager whose breaker state cannot be read for the rows named in `broken`. */
function managerWith(broken: readonly string[]): DeepJobEnginesManager {
  const search = {
    engineIsOpen: vi.fn((id: string) =>
      broken.includes(id) ? Promise.reject(new Error('state store down')) : Promise.resolve(false),
    ),
    executeEnginePage: vi.fn().mockResolvedValue({
      providers: [{ errorCode: null }],
      searchRequestCount: 1,
      results: [
        {
          url: 'https://a.example/1',
          title: 'One',
          snippet: 'text',
          score: 1,
          providerKind: 'SEARXNG',
          publishedAt: null,
          freshness: null,
        },
      ],
    }),
  };
  return new DeepJobEnginesManager(search as unknown as SearchExecutionService);
}

const ask = (manager: DeepJobEnginesManager, ids: readonly string[]) =>
  manager.ask({
    userId: 'u',
    query: 'solar recycling',
    meta: undefined,
    weight: 1,
    engines: ids.map((id) => engine(id)),
    tunables: { ...readDeepDiscoveryTunables(), pagesPerQuery: 1 },
    pausedUntil: new Map<string, number>(),
    now: () => 1000,
  });

describe('one broken engine row', () => {
  it('keeps what the other rows found', async () => {
    const answer = await ask(managerWith(['bad']), ['bad', 'good']);

    expect(answer.engines).toEqual(['good']);
    expect(answer.answered).toBe(1);
    expect(answer.hits).toHaveLength(1);
  });

  it('fails the query when every row breaks, so the slice is tried again', async () => {
    await expect(ask(managerWith(['bad', 'worse']), ['bad', 'worse'])).rejects.toThrow(
      'state store down',
    );
  });
});
