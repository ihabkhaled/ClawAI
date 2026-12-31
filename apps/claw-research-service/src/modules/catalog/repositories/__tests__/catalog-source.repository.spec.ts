import { vi } from 'vitest';

import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { CatalogSourceRepository } from '../catalog-source.repository';

describe('CatalogSourceRepository.switchOffUntouchedSeeded', () => {
  it('filters on seeded, enabled and never edited, only turns the row off, and never deletes', async () => {
    const updateMany = vi.fn(() => Promise.resolve({ count: 3 }));
    const deleteMany = vi.fn();
    const prisma = prismaDouble({
      researchCatalogSource: { updateMany, deleteMany },
    });

    const count = await new CatalogSourceRepository(prisma).switchOffUntouchedSeeded(['a.example']);

    expect(count).toBe(3);
    expect(updateMany).toHaveBeenCalledWith({
      where: { domain: { in: ['a.example'] }, isSystem: true, enabled: true, updatedBy: null },
      data: { enabled: false },
    });
    expect(deleteMany).not.toHaveBeenCalled();
  });
});

describe('CatalogSourceRepository probe run reads', () => {
  it('asks for enabled, unvisited sources of the scope, never-probed first, skipping failures', async () => {
    const findMany = vi.fn(() => Promise.resolve([]));
    const count = vi.fn(() => Promise.resolve(7));
    const repository = new CatalogSourceRepository(
      prismaDouble({
        researchCatalogSource: { findMany, count },
      }),
    );
    const before = new Date('2026-12-18T00:00:00Z');

    await repository.nextForProbe({ country: 'EG', type: null }, before, ['x'], 2);
    await repository.nextForProbe({ country: null, type: null }, before, [], 5);

    // A list column has no `has` operator: the country is bound and compared against the column.
    const inEgypt = { raw: '? = ANY(?)', values: ['EG', '<countries>'] };
    expect(findMany).toHaveBeenNthCalledWith(1, {
      where: {
        enabled: true,
        ...inEgypt,
        id: { notIn: ['x'] },
        OR: [{ lastProbedAt: null }, { lastProbedAt: { lt: before } }],
      },
      orderBy: [{ lastProbedAt: { sort: 'asc', nulls: 'first' } }, { domain: 'asc' }],
      take: 2,
    });
    expect(await repository.countProbeable({ country: 'EG', type: null })).toBe(7);
    expect(count).toHaveBeenCalledWith({ where: { enabled: true, ...inEgypt } });
  });
});
