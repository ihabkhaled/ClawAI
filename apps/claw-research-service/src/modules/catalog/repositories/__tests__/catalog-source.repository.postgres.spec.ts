import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  ResearchProbeVerdict,
  ResearchReadRoute,
  ResearchSourceType,
} from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { CatalogProbeRepository } from '../catalog-probe.repository';
import { CatalogSourceRepository } from '../catalog-source.repository';

describe.skipIf(!specDatabaseUrl)('catalogue repositories on PostgreSQL', () => {
  let database: ReturnType<typeof connectSpecDatabase>;
  let repo: CatalogSourceRepository;

  beforeAll(() => {
    database = connectSpecDatabase();
    repo = new CatalogSourceRepository(database.prisma);
  });
  afterAll(async () => database.close());

  // A country and a language nobody else uses keep each test's filter to its own rows.
  const code = (): string => `x-${randomUUID()}`;
  const source = (domain: string, country: string, over = {}) => ({
    domain,
    name: `Name ${domain}`,
    homeUrl: `https://${domain}`,
    countries: [country, 'zz'],
    languages: [country],
    ...over,
  });

  it('filters by country, language, type, verdict, feed, switch and search text', async () => {
    const [country, other] = [code(), code()];
    const [a, b, c] = [`a-${country}.example`, `b-${country}.example`, `c-${country}.example`];
    await repo.create(source(a, country, { sourceType: ResearchSourceType.NEWS, feedUrl: 'f' }));
    await repo.create(source(b, country, { lastVerdict: ResearchProbeVerdict.DEAD }));
    await repo.create(source(c, other, { enabled: false }));
    const domains = async (filter: Parameters<CatalogSourceRepository['page']>[0]) =>
      (await repo.page(filter, 0, 10)).rows.map((row) => row.domain);

    expect(await domains({ countries: [country] })).toEqual([a, b]);
    expect(await domains({ countries: [country, other] })).toEqual([a, b, c]);
    expect(await domains({ languages: [other] })).toEqual([c]);
    expect(await domains({ countries: [country], types: [ResearchSourceType.NEWS] })).toEqual([a]);
    expect(await domains({ countries: [country], verdicts: [ResearchProbeVerdict.DEAD] })).toEqual([
      b,
    ]);
    expect(await domains({ countries: [country], unprobed: true })).toEqual([a]);
    expect(await domains({ countries: [country], withFeedOnly: true })).toEqual([a]);
    expect(await domains({ countries: [other], enabled: true })).toEqual([]);
    expect(await domains({ search: ` ${b.toUpperCase()} ` })).toEqual([b]);
    expect(await domains({ search: `%${country}` })).toEqual([]);
    expect(await repo.page({ countries: [country] }, 1, 1)).toMatchObject({
      total: 2,
      rows: [{ domain: b }],
    });
  });

  it('picks enabled sources, best proven first', async () => {
    const country = code();
    const [low, high, off] = [`l-${country}`, `h-${country}`, `o-${country}`];
    await repo.create(source(low, country, { successCount: 1 }));
    await repo.create(source(high, country, { successCount: 5 }));
    await repo.create(source(off, country, { successCount: 9, enabled: false }));

    const picked = await repo.pick({ countries: [country] }, 5);

    expect(picked.map((row) => row.domain)).toEqual([high, low]);
  });

  it('adds only new domains, finds, changes and deletes rows', async () => {
    const country = code();
    const [one, two] = [`1-${country}`, `2-${country}`];
    expect(await repo.createMissing([source(one, country)])).toBe(1);
    expect(await repo.createMissing([source(one, country), source(two, country)])).toBe(1);
    const made = await repo.findByDomain(one);
    const id = made?.id ?? '';

    expect((await repo.findById(id))?.domain).toBe(one);
    expect(await repo.findManyByDomains([one, two, 'nope'])).toHaveLength(2);
    expect(await repo.listDomains()).toEqual(expect.arrayContaining([one, two]));
    expect(await repo.countAll()).toBeGreaterThanOrEqual(2);
    expect((await repo.update(id, { name: 'renamed' })).name).toBe('renamed');
    expect((await repo.delete(id)).domain).toBe(one);
    await expect(repo.delete(id)).rejects.toThrow('ResearchCatalogSource');
    await expect(repo.update(id, { name: 'x' })).rejects.toThrow('ResearchCatalogSource');
  });

  it('switches off only seeded rows nobody has touched', async () => {
    const country = code();
    const [seeded, edited, manual] = [`s-${country}`, `e-${country}`, `m-${country}`];
    await repo.create(source(seeded, country, { isSystem: true }));
    await repo.create(source(edited, country, { isSystem: true, updatedBy: 'admin' }));
    await repo.create(source(manual, country));

    expect(await repo.switchOffUntouchedSeeded([seeded, edited, manual])).toBe(1);
    expect((await repo.findByDomain(seeded))?.enabled).toBe(false);
    expect((await repo.findByDomain(edited))?.enabled).toBe(true);
  });

  it('records probe results and counts successes and failures apart', async () => {
    const domain = `p-${code()}`;
    const { id } = await repo.create(source(domain, code(), { feedUrl: 'old' }));
    const at = new Date('2026-06-01T00:00:00.000Z');

    await repo.recordProbe(id, {
      verdict: ResearchProbeVerdict.READ_FEED,
      route: ResearchReadRoute.FEED,
      feedUrl: 'new',
      success: true,
      at,
    });
    const after = await repo.recordProbe(id, {
      verdict: ResearchProbeVerdict.BLOCKED,
      route: null,
      feedUrl: null,
      success: false,
      at,
    });

    expect(after).toMatchObject({
      lastVerdict: ResearchProbeVerdict.BLOCKED,
      readRoute: null,
      feedUrl: 'new',
      successCount: 1,
      failureCount: 1,
    });
    expect(after.lastProbedAt).toEqual(at);
  });

  it('hands a probe run never-probed sources first, within its scope and not skipped', async () => {
    const country = code();
    const names = ['never', 'old', 'recent', 'skipped', 'off'].map((n) => `${n}-${country}`);
    const [never, old, recent, skipped, off] = names as [string, string, string, string, string];
    await repo.create(source(never, country));
    await repo.create(source(old, country, { lastProbedAt: new Date('2026-01-01') }));
    await repo.create(source(recent, country, { lastProbedAt: new Date('2026-09-01') }));
    const skip = await repo.create(source(skipped, country));
    await repo.create(source(off, country, { enabled: false }));
    const scope = { country, type: null };

    const next = await repo.nextForProbe(scope, new Date('2026-06-01'), [skip.id], 10);

    expect(next.map((row) => row.domain)).toEqual([never, old]);
    expect(await repo.countProbeable(scope)).toBe(4);
    expect(await repo.countProbeable({ country, type: ResearchSourceType.VIDEO })).toBe(0);
  });

  describe('CatalogProbeRepository', () => {
    it('stores probes and lists the newest of one source', async () => {
      const probes = new CatalogProbeRepository(database.prisma);
      const { id: sourceId } = await repo.create(source(`q-${code()}`, code()));
      const probe = (url: string, createdAt: Date) => ({
        sourceId,
        runId: randomUUID(),
        url,
        method: 'GET',
        vantage: 'local',
        verdict: ResearchProbeVerdict.DEAD,
        createdAt,
      });

      expect(
        await probes.createMany([
          probe('old', new Date('2026-01-01')),
          probe('new', new Date('2026-02-01')),
        ]),
      ).toBe(2);
      expect((await probes.listForSource(sourceId, 1)).map((row) => row.url)).toEqual(['new']);
    });
  });
});
