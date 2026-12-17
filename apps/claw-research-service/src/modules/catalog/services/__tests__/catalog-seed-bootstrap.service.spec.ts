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
    // Same rule as the database filter: seeded, enabled and never edited by an administrator.
    switchOffUntouchedSeeded: vi.fn((domains: string[]) => {
      let count = 0;
      for (const domain of domains) {
        const row = table.get(domain);
        if (row?.isSystem === true && row.enabled === true && !row.updatedBy) {
          row.enabled = false;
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

  describe('switching off seeded rows that were found hijacked, parked or gone', () => {
    const seeded = (extra: Record<string, unknown> = {}) => ({
      isSystem: true,
      enabled: true,
      updatedBy: null,
      ...extra,
    });

    it('switches off an untouched seeded row and never deletes it', async () => {
      const { repo, table } = fakeTable({ 'dead.example.com': seeded() });
      const count = await new CatalogSeedBootstrapService(repo, audit).switchOff([
        'dead.example.com',
      ]);
      expect(count).toBe(1);
      expect(table.get('dead.example.com')).toMatchObject({ enabled: false, isSystem: true });
      expect(table.size).toBe(1);
    });

    it('leaves a row an administrator edited, enabled again or added themselves exactly as it was', async () => {
      const edited = seeded({ updatedBy: 'admin-1', name: 'Kept name' });
      const reEnabled = seeded({ updatedBy: 'admin-2' });
      const own = { isSystem: false, enabled: true, updatedBy: 'admin-3' };
      const { repo, table } = fakeTable({
        'edited.example.com': edited,
        'reenabled.example.com': reEnabled,
        'own.example.com': own,
      });
      const count = await new CatalogSeedBootstrapService(repo, audit).switchOff([
        'edited.example.com',
        'reenabled.example.com',
        'own.example.com',
      ]);
      expect(count).toBe(0);
      expect(table.get('edited.example.com')).toMatchObject({ enabled: true, name: 'Kept name' });
      expect(table.get('reenabled.example.com')).toMatchObject({ enabled: true });
      expect(table.get('own.example.com')).toMatchObject({ enabled: true });
    });

    it('is idempotent: the second run switches off nothing', async () => {
      const { repo } = fakeTable({ 'dead.example.com': seeded() });
      const service = new CatalogSeedBootstrapService(repo, audit);
      await service.switchOff(['dead.example.com']);
      expect(await service.switchOff(['dead.example.com'])).toBe(0);
    });

    it('does nothing for a domain that is not in the table', async () => {
      const { repo, table } = fakeTable();
      expect(
        await new CatalogSeedBootstrapService(repo, audit).switchOff(['gone.example.com']),
      ).toBe(0);
      expect(table.size).toBe(0);
    });
  });
});
