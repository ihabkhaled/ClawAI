import { vi } from 'vitest';

import { CatalogSourceRepository } from '../catalog-source.repository';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';

describe('CatalogSourceRepository.switchOffUntouchedSeeded', () => {
  it('filters on seeded, enabled and never edited, only turns the row off, and never deletes', async () => {
    const updateMany = vi.fn(() => Promise.resolve({ count: 3 }));
    const deleteMany = vi.fn();
    const prisma = {
      researchCatalogSource: { updateMany, deleteMany },
    } as unknown as PrismaService;

    const count = await new CatalogSourceRepository(prisma).switchOffUntouchedSeeded(['a.example']);

    expect(count).toBe(3);
    expect(updateMany).toHaveBeenCalledWith({
      where: { domain: { in: ['a.example'] }, isSystem: true, enabled: true, updatedBy: null },
      data: { enabled: false },
    });
    expect(deleteMany).not.toHaveBeenCalled();
  });
});
