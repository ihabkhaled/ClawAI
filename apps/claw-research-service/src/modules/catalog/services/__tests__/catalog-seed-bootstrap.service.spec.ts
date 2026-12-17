import { vi } from 'vitest';

import { ResearchSourceType } from '../../../../generated/prisma';
import { CatalogSeedBootstrapService } from '../catalog-seed-bootstrap.service';
import type { CatalogSourceRepository } from '../../repositories/catalog-source.repository';
import type { CatalogAuditService } from '../catalog-audit.service';
import type { CatalogSeedRow } from '../../types/catalog.types';

const ROWS: CatalogSeedRow[] = [
  {
    domain: 'a.example.com',
    sourceType: ResearchSourceType.NEWS,
    countries: ['EG'],
    languages: ['ar'],
  },
  {
    domain: 'b.example.com',
    sourceType: ResearchSourceType.FORUM,
    countries: ['EG', 'SA'],
    languages: ['ar', 'en'],
  },
];

/** An in-memory table that behaves like `createMany(skipDuplicates)`: it never touches a row that exists. */
function fakeTable(initial: Record<string, Record<string, unknown>> = {}) {
  const table = new Map(Object.entries(initial));
  const repo = {
    listDomains: vi.fn(() => Promise.resolve([...table.keys()])),
    createMissing: vi.fn((rows: { domain: string }[]) => {
      let count = 0;
      for (const row of rows) {
        if (!table.has(row.domain)) {
          table.set(row.domain, row);
          count += 1;
        }
      }
      return Promise.resolve(count);
    }),
  };
  return { table, repo: repo as unknown as CatalogSourceRepository, raw: repo };
}

describe('CatalogSeedBootstrapService', () => {
  const audit = { record: vi.fn() } as unknown as CatalogAuditService;

  it('inserts every missing domain with no verdict, UNKNOWN is the schema default, and marks it as seeded', async () => {
    const { repo, table } = fakeTable();
    const created = await new CatalogSeedBootstrapService(repo, audit).seed(ROWS);
    expect(created).toBe(2);
    const row = table.get('b.example.com');
    expect(row).toMatchObject({
      name: 'b.example.com',
      homeUrl: 'https://b.example.com/',
      countries: ['EG', 'SA'],
      isSystem: true,
    });
    expect(row).not.toHaveProperty('lastVerdict');
    expect(row).not.toHaveProperty('ownershipLabel');
  });

  it('is idempotent: the second run inserts nothing', async () => {
    const { repo } = fakeTable();
    const service = new CatalogSeedBootstrapService(repo, audit);
    await service.seed(ROWS);
    expect(await service.seed(ROWS)).toBe(0);
  });

  it('never overwrites a row an administrator edited, and sends only the missing domains to the database', async () => {
    const edited = {
      domain: 'a.example.com',
      name: 'Edited name',
      enabled: false,
      countries: ['QA'],
    };
    const { repo, table, raw } = fakeTable({ 'a.example.com': edited });
    await new CatalogSeedBootstrapService(repo, audit).seed(ROWS);
    expect(table.get('a.example.com')).toBe(edited);
    expect(raw.createMissing.mock.calls[0]?.[0]).toEqual([
      expect.objectContaining({ domain: 'b.example.com' }),
    ]);
  });

  it('does not stop the service from starting when the seed fails', async () => {
    const failing = {
      listDomains: vi.fn(() => Promise.reject(new Error('db down'))),
    } as unknown as CatalogSourceRepository;
    await expect(
      new CatalogSeedBootstrapService(failing, audit).onModuleInit(),
    ).resolves.toBeUndefined();
  });

  it('seeds the committed catalogue on boot', async () => {
    const { repo, table } = fakeTable();
    await new CatalogSeedBootstrapService(repo, audit).onModuleInit();
    expect(table.size).toBeGreaterThan(3000);
  });
});
