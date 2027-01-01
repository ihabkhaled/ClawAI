import { describe, expect, it, vi } from 'vitest';

import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { SearchProviderRepository } from '../search-provider.repository';

function build() {
  const findMany = vi.fn(async () => []);
  const repository = new SearchProviderRepository(prismaDouble({ searchProvider: { findMany } }));
  return { repository, findMany };
}

const whereOf = (findMany: ReturnType<typeof vi.fn>): Record<string, unknown> =>
  (findMany.mock.calls[0]?.[0] as { where: Record<string, unknown> }).where;

describe('search rows by who may ask them', () => {
  it('never hands a Deep-research-only or archived row to chat research', async () => {
    const { repository, findMany } = build();

    await repository.findEnabled();

    expect(whereOf(findMany)).toMatchObject({ deepResearchOnly: false, archivedAt: null });
  });

  it('gives a Deep research job every enabled search row except an archived or out-of-credit one', async () => {
    const { repository, findMany } = build();

    await repository.findForDeepResearch();

    const where = whereOf(findMany);
    expect(where).toMatchObject({
      enabled: true,
      purpose: 'SEARCH',
      archivedAt: null,
      creditExhaustedAt: null,
    });
    expect(where).not.toHaveProperty('deepResearchOnly');
  });
});
