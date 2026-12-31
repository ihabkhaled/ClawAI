import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CatalogHealthStatus } from '../../../../common/enums/catalog-health-status.enum';
import { CatalogStatus } from '../../../../common/enums/catalog-status.enum';
import { RiskLevel } from '../../../../common/enums/risk-level.enum';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/plugin-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type NewCuratedEntry } from '../../types/curation.types';
import { CuratedCatalogRepository } from '../curated-catalog.repository';

describe.skipIf(!specDatabaseUrl)('CuratedCatalogRepository on PostgreSQL', () => {
  let close: () => Promise<void>;
  let repository: CuratedCatalogRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    close = database.close;
    repository = new CuratedCatalogRepository(database.prisma);
  });

  afterAll(async () => close());

  const manifest = (names: string[]): NewCuratedEntry['manifest'] =>
    ({
      tools: names.map((name) => ({ name, riskLevel: RiskLevel.READ, scopes: ['read'] })),
    }) as unknown as NewCuratedEntry['manifest'];

  const entry = (slug: string, names: string[] = ['b', 'a']): NewCuratedEntry => ({
    slug,
    status: CatalogStatus.DRAFT,
    globallyEnabled: true,
    needsVerification: true,
    category: 'dev',
    publisher: 'acme',
    iconKey: 'icon',
    homepageUrl: null,
    translations: { en: { name: 'N' } },
    allowedPlanSlugs: ['pro'],
    adminNotes: null,
    manifest: manifest(names),
    manifestHash: 'h1',
  });

  const create = async (names?: string[]): Promise<string> => {
    const slug = uid('curated');
    await repository.create(entry(slug, names), '1.0.0');
    return slug;
  };

  it('creates the entry with a current version and its tools in name order', async () => {
    const slug = await create();

    expect(await repository.slugExists(slug)).toBe(true);
    expect(await repository.slugExists(uid('x'))).toBe(false);
    expect(await repository.findBySlug(uid('x'))).toBeNull();
    const record = await repository.findBySlug(slug);
    expect(record).toMatchObject({
      status: CatalogStatus.DRAFT,
      allowedPlanSlugs: ['pro'],
      translations: { en: { name: 'N' } },
      installCount: 0,
      current: {
        version: '1.0.0',
        manifestHash: 'h1',
        tools: [
          { name: 'a', disabledByAdmin: false },
          { name: 'b', disabledByAdmin: false },
        ],
      },
    });
    const empty = await create([]);
    expect((await repository.findBySlug(empty))?.current?.tools).toEqual([]);
  });

  it('adds a version keeping switched off tools off, all or nothing', async () => {
    const slug = await create();
    const id = (await repository.findBySlug(slug))?.id ?? '';
    const update = {
      status: CatalogStatus.PUBLISHED,
      needsVerification: false,
      category: 'ops',
      publisher: 'acme',
      iconKey: 'icon2',
      homepageUrl: 'https://acme.example',
      translations: { en: { name: 'M' } },
      allowedPlanSlugs: [],
      adminNotes: 'note',
    };
    const version = {
      version: '1.1.0',
      manifest: manifest(['a', 'c']),
      manifestHash: 'h2',
      disabledTools: ['a'],
    };

    await repository.update(id, update, version);
    await repository.update(id, update, null);
    await expect(repository.update(id, { ...update, category: 'bad' }, version)).rejects.toThrow(
      'duplicate key',
    );
    await repository.update(id, update, { ...version, version: '1.2.0', manifest: manifest([]) });

    const record = await repository.findBySlug(slug);
    expect(record).toMatchObject({
      category: 'ops',
      allowedPlanSlugs: [],
      current: { version: '1.2.0', tools: [] },
    });
    await repository.update(id, update, { ...version, version: '1.3.0' });
    expect((await repository.findBySlug(slug))?.current?.tools).toEqual([
      { name: 'a', riskLevel: RiskLevel.READ, disabledByAdmin: true },
      { name: 'c', riskLevel: RiskLevel.READ, disabledByAdmin: false },
    ]);
  });

  it('switches, probes and soft deletes an entry, which stays out of the live list', async () => {
    const slug = await create();
    const id = (await repository.findBySlug(slug))?.id ?? '';

    await repository.setEnabled(id, false);
    await repository.writeHealth(id, {
      status: CatalogHealthStatus.DOWN,
      latencyMs: 12,
      errorCode: 'TIMEOUT',
    });
    expect(await repository.findBySlug(slug)).toMatchObject({
      globallyEnabled: false,
      health: { status: CatalogHealthStatus.DOWN, latencyMs: 12, errorCode: 'TIMEOUT' },
    });
    const live = async (includeDeleted: boolean): Promise<boolean> =>
      (await repository.findAllCurated(includeDeleted)).some((record) => record.slug === slug);
    expect(await live(false)).toBe(true);

    await repository.softDelete(id);

    expect(await live(false)).toBe(false);
    expect(await live(true)).toBe(true);
    const gone = await repository.findBySlug(slug);
    expect(gone).toMatchObject({ status: CatalogStatus.HIDDEN, featured: false });
    expect(gone?.deletedAt).toBeInstanceOf(Date);
    await expect(repository.setEnabled(uid('x'), true)).rejects.toThrow('PluginCatalogEntry');
  });
});
