import { describe, expect, it, vi } from 'vitest';

import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { SearchProviderRepository } from '../search-provider.repository';

describe('SearchProviderRepository.claimCreditRechecks', () => {
  const cutoff = new Date('2026-12-17T06:00:00Z');
  const now = new Date('2026-12-17T12:00:00Z');
  const stale = (id: string, at: string) => ({ id, creditExhaustedAt: new Date(at) });

  it('asks only for live rows marked at or before the cutoff and re-stamps each only if nobody did first', async () => {
    const findMany = vi.fn(async () => [
      stale('a', '2026-12-01T00:00:00Z'),
      stale('b', '2026-12-02T00:00:00Z'),
    ]);
    const updateMany = vi
      .fn()
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    const repository = new SearchProviderRepository(
      prismaDouble({
        searchProvider: { findMany, updateMany },
      }),
    );

    const claimed = await repository.claimCreditRechecks(cutoff, now);

    expect(findMany).toHaveBeenCalledWith({
      where: { archivedAt: null, creditExhaustedAt: { not: null, lte: cutoff } },
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'a', creditExhaustedAt: new Date('2026-12-01T00:00:00Z') },
      data: { creditExhaustedAt: now },
    });
    // Another process re-stamped b first: only a is ours.
    expect(claimed.map((row) => (row as { id: string }).id)).toEqual(['a']);
  });
});
