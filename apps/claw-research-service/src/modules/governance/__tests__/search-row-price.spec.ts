import { describe, expect, it, vi } from 'vitest';

import { ResearchSpendKind } from '../enums/research-spend-kind.enum';
import { ResearchSpendService } from '../services/research-spend.service';

const PRICES = {
  search: { SERPAPI: 15_000, GENERIC_HTTP: 5_000 },
  platformCall: 0,
  pageFetch: 0,
  pageExtract: 0,
};

/** A provider row can carry its own price per call; without one, today's price per kind applies. */
describe('the price of one search call in the research cost ledger', () => {
  const build = () => {
    const addDirect = vi.fn(async () => {});
    const service = new ResearchSpendService(
      { current: async () => ({ settings: { unitCosts: PRICES } }) } as never,
      { addDirect } as never,
    );
    return { service, addDirect };
  };

  it('uses the row price when it has one', async () => {
    const { service, addDirect } = build();

    service.record('user-1', ResearchSpendKind.SEARCH, 3, 'GENERIC_HTTP', 600);
    await vi.waitFor(() => expect(addDirect).toHaveBeenCalled());

    expect(addDirect).toHaveBeenCalledWith(
      expect.objectContaining({ searchCalls: 3, costMicroUsd: 1_800 }),
    );
  });

  it('falls back to the price of the provider kind when the row has none', async () => {
    const { service, addDirect } = build();

    service.record('user-1', ResearchSpendKind.SEARCH, 2, 'SERPAPI', null);
    service.record('user-1', ResearchSpendKind.SEARCH, 1, 'SERPAPI');
    await vi.waitFor(() => expect(addDirect).toHaveBeenCalledTimes(2));

    expect(addDirect).toHaveBeenNthCalledWith(1, expect.objectContaining({ costMicroUsd: 30_000 }));
    expect(addDirect).toHaveBeenNthCalledWith(2, expect.objectContaining({ costMicroUsd: 15_000 }));
  });

  it('a row price of zero is a real price (a free vendor), not a missing one', async () => {
    const { service, addDirect } = build();

    service.record('user-1', ResearchSpendKind.SEARCH, 4, 'GENERIC_HTTP', 0);
    await vi.waitFor(() => expect(addDirect).toHaveBeenCalled());

    expect(addDirect).toHaveBeenCalledWith(
      expect.objectContaining({ searchCalls: 4, costMicroUsd: 0 }),
    );
  });
});
