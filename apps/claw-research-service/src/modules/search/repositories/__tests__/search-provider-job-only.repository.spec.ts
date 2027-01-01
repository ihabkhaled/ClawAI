import { vi } from 'vitest';

import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { SearchProviderRepository } from '../search-provider.repository';

describe('SearchProviderRepository: job-only rows stay out of chat', () => {
  const build = (): {
    repository: SearchProviderRepository;
    findMany: ReturnType<typeof vi.fn>;
  } => {
    const findMany = vi.fn(async () => []);
    const repository = new SearchProviderRepository(prismaDouble({ searchProvider: { findMany } }));
    return { repository, findMany };
  };
  const whereOf = (findMany: ReturnType<typeof vi.fn>, call = 0): Record<string, unknown> =>
    (findMany.mock.calls[call]?.[0] as { where: Record<string, unknown> }).where;

  it('findEnabled filters job-only rows out, whatever else is set', async () => {
    const { repository, findMany } = build();
    await repository.findEnabled();
    expect(whereOf(findMany)).toMatchObject({
      enabled: true,
      deepResearchOnly: false,
      purpose: 'SEARCH',
      kind: { not: 'ACTOR_RUN' },
    });
  });

  it('findFirstEnabled carries the same chat filter', async () => {
    const { repository, findMany } = build();
    await repository.findFirstEnabled();
    expect(whereOf(findMany)).toMatchObject({
      deepResearchOnly: false,
      kind: { not: 'ACTOR_RUN' },
    });
  });

  it('findEnabledVendorRows asks only for enabled active job-only rows that are not archived', async () => {
    const { repository, findMany } = build();
    await repository.findEnabledVendorRows();
    const where = whereOf(findMany);
    expect(where).toMatchObject({ enabled: true, status: 'ACTIVE', archivedAt: null });
    expect(JSON.stringify(where['OR'])).toContain('PLATFORM_READ');
    expect(JSON.stringify(where['OR'])).toContain('ACTOR_RUN');
  });
});
