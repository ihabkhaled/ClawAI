import { describe, expect, it } from 'vitest';

import { SEARCH_PROVIDER_ROW_SEEDS } from '../../seeds/search-provider-row.seed';
import { SEARCH_PROVIDER_TEMPLATE_SEEDS } from '../../seeds/search-provider-template.seed';
import { isAskableProvider } from '../../utilities/provider-askable.utility';
import { type Harness, searchProviderHarness } from './support/search-provider-harness';

/** A provider row as production has it today: made by hand, before templates, with its own key and settings. */
const legacyRow = async (h: Harness, over: Record<string, unknown>) =>
  h.prisma.providers.create({
    data: {
      kind: 'TAVILY',
      name: 'Tavily',
      baseUrl: 'https://api.tavily.com',
      encryptedSecret: 'sealed-by-someone',
      secretVersion: 3,
      enabled: true,
      status: 'ACTIVE',
      priority: 20,
      publicConfig: { maxResults: 7 },
      ...over,
    },
  });

const askedIds = async (h: Harness): Promise<string[]> =>
  (await h.providers.findEnabled()).map((row) => row.id);

describe('SearchProviderSeedService', () => {
  it('seeds every template and every row once, and a second run adds nothing', async () => {
    const h = searchProviderHarness();

    const first = await h.seed.seed();
    const second = await h.seed.seed();

    expect(first).toEqual({
      templates: SEARCH_PROVIDER_TEMPLATE_SEEDS.length,
      rows: SEARCH_PROVIDER_ROW_SEEDS.length,
    });
    expect(second).toEqual({ templates: 0, rows: 0 });
    expect(h.prisma.templates.rows).toHaveLength(SEARCH_PROVIDER_TEMPLATE_SEEDS.length);
    expect(h.prisma.providers.rows).toHaveLength(SEARCH_PROVIDER_ROW_SEEDS.length);
  });

  it('seeds rows switched off, without a key, named by vendor and tied to their template', async () => {
    const h = searchProviderHarness();
    await h.seed.seed();

    for (const row of h.prisma.providers.rows) {
      expect(row['enabled']).toBe(false);
      expect(row['status']).toBe('DISABLED');
      expect(row['encryptedSecret']).toBeNull();
      expect(row['templateId']).not.toBeNull();
      expect(row['vendor']).not.toBeNull();
    }
    const google = h.prisma.providers.rows.find((row) => row['name'] === 'Serpent Google');
    expect(
      (google?.['publicConfig'] as { mapping: { request: { fixed: { engine: string } } } }).mapping
        .request.fixed.engine,
    ).toBe('google');
    const yandex = h.prisma.providers.rows.find((row) => row['name'] === 'SerpAPI Yandex');
    expect(yandex?.['publicConfig']).toEqual({ engine: 'yandex', queryParam: 'text' });
    expect(google?.['costMicroUsdPerCall']).toBe(600);
  });

  it('never overwrites a system template an admin changed', async () => {
    const h = searchProviderHarness();
    await h.seed.seed();
    const edited = h.prisma.templates.rows.find((row) => row['slug'] === 'serpent-web');
    Object.assign(edited ?? {}, {
      label: 'Our Serpent',
      baseUrl: 'https://proxy.ours.example',
      timeoutMs: 9_000,
    });

    await h.seed.seed();

    const after = h.prisma.templates.rows.find((row) => row['slug'] === 'serpent-web');
    expect(after?.['label']).toBe('Our Serpent');
    expect(after?.['baseUrl']).toBe('https://proxy.ours.example');
    expect(after?.['timeoutMs']).toBe(9_000);
  });

  it('never touches an existing row, whatever its name, key or settings', async () => {
    const h = searchProviderHarness();
    const mine = await legacyRow(h, {
      name: 'Serpent Google',
      kind: 'SERPAPI',
      enabled: true,
      encryptedSecret: 'my-sealed-key',
      priority: 5,
      publicConfig: { engine: 'google' },
    });
    const before = JSON.stringify(h.prisma.providers.rows.find((row) => row['id'] === mine['id']));

    await h.seed.seed();
    await h.seed.seed();

    expect(JSON.stringify(h.prisma.providers.rows.find((row) => row['id'] === mine['id']))).toBe(
      before,
    );
    expect(h.prisma.providers.rows.filter((row) => row['name'] === 'Serpent Google')).toHaveLength(
      1,
    );
    expect(h.prisma.providers.rows).toHaveLength(SEARCH_PROVIDER_ROW_SEEDS.length);
  });

  it('does not stop the service from starting when the database fails', async () => {
    const h = searchProviderHarness();
    h.prisma.templates.findMany = async () => {
      throw new Error('database down');
    };

    await expect(h.seed.onModuleInit()).resolves.toBeUndefined();
  });

  it('survives another replica seeding at the same moment', async () => {
    const h = searchProviderHarness();
    await Promise.all([h.seed.seed(), h.seed.seed()]);

    expect(h.prisma.templates.rows).toHaveLength(SEARCH_PROVIDER_TEMPLATE_SEEDS.length);
    expect(h.prisma.providers.rows).toHaveLength(SEARCH_PROVIDER_ROW_SEEDS.length);
  });
});

describe('provider selection before and after the seed', () => {
  it('asks exactly the same providers: production search behaves as today', async () => {
    const h = searchProviderHarness();
    const tavily = await legacyRow(h, { name: 'Tavily' });
    const ollama = await legacyRow(h, {
      name: 'Ollama Web Search',
      kind: 'OLLAMA_WEB',
      encryptedSecret: null,
      priority: 10,
    });
    await legacyRow(h, { name: 'Brave off', kind: 'BRAVE', enabled: false });
    const before = await askedIds(h);

    await h.seed.seed();
    const after = await askedIds(h);

    expect(before).toEqual([ollama['id'], tavily['id']]);
    expect(after).toEqual(before);
    expect(await h.providers.findFirstEnabled()).toEqual(
      expect.objectContaining({ id: ollama['id'] }),
    );
  });

  it('a seeded row is not asked even when someone switches it on without a key', async () => {
    const h = searchProviderHarness();
    await h.seed.seed();
    const row = h.prisma.providers.rows.find((candidate) => candidate['name'] === 'Serpent Bing');
    Object.assign(row ?? {}, { enabled: true, status: 'ACTIVE' });

    expect(await askedIds(h)).toEqual([]);
    expect(isAskableProvider(row as never)).toBe(false);
  });

  it('a seeded row with a key and switched on is asked; archived and out-of-credit rows never are', async () => {
    const h = searchProviderHarness();
    await h.seed.seed();
    const rows = h.prisma.providers.rows;
    const bing = rows.find((candidate) => candidate['name'] === 'Serpent Bing');
    const google = rows.find((candidate) => candidate['name'] === 'Serpent Google');
    const brave = rows.find((candidate) => candidate['name'] === 'Serpent Brave');
    for (const row of [bing, google, brave]) {
      Object.assign(row ?? {}, { enabled: true, status: 'ACTIVE', encryptedSecret: 'sealed' });
    }
    Object.assign(google ?? {}, { creditExhaustedAt: new Date() });
    Object.assign(brave ?? {}, { archivedAt: new Date() });

    expect(await askedIds(h)).toEqual([bing?.['id']]);
  });
});
