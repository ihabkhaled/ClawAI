import { vi } from 'vitest';

import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { CatalogBlockRepository } from '../catalog-block.repository';

describe('CatalogBlockRepository', () => {
  it('reads, writes and deletes blocked domains through the table', async () => {
    const row = { id: 'b1', domain: 'a.example' };
    const table = {
      findMany: vi.fn(() => Promise.resolve([row])),
      findUnique: vi.fn(() => Promise.resolve(row)),
      create: vi.fn(() => Promise.resolve(row)),
      delete: vi.fn(() => Promise.resolve(row)),
    };
    const repository = new CatalogBlockRepository({
      researchBlockedDomain: table,
    } as unknown as PrismaService);

    await repository.list(10);
    await repository.findByDomain('a.example');
    await repository.findById('b1');
    await repository.create({ domain: 'a.example', reason: 'r', reference: null, createdBy: 'u' });
    await repository.delete('b1');

    expect(table.findMany).toHaveBeenCalledWith({ orderBy: { domain: 'asc' }, take: 10 });
    expect(table.findUnique).toHaveBeenCalledWith({ where: { domain: 'a.example' } });
    expect(table.findUnique).toHaveBeenCalledWith({ where: { id: 'b1' } });
    expect(table.delete).toHaveBeenCalledWith({ where: { id: 'b1' } });
  });

  it('purges cached pages of the domain and its subdomains and returns the count', async () => {
    const deleteMany = vi.fn(() => Promise.resolve({ count: 4 }));
    const repository = new CatalogBlockRepository({
      pageCache: { deleteMany },
    } as unknown as PrismaService);

    expect(await repository.purgeCachedPages('a.example')).toBe(4);
    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { url: { startsWith: 'https://a.example/' } },
          { url: { startsWith: 'http://a.example/' } },
          { url: { contains: '.a.example/' } },
        ],
      },
    });
  });
});
