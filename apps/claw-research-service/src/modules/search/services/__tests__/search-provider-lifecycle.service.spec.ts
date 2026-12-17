import { beforeEach, describe, expect, it } from 'vitest';

import { decryptString } from '../../../../common/utilities/crypto.utility';
import { FAKE_KEY, type Harness, searchProviderHarness } from './support/search-provider-harness';

const ACTOR = 'admin-1';
const NEW_KEY = 'fake-credential-2';

let h: Harness;
const rowNamed = (name: string) => h.prisma.providers.rows.find((row) => row['name'] === name);
const idOf = (name: string): string => String(rowNamed(name)?.['id']);
const templateId = (slug: string): string =>
  String(h.prisma.templates.rows.find((row) => row['slug'] === slug)?.['id']);

beforeEach(async () => {
  h = searchProviderHarness();
  await h.seed.seed();
});

describe('Duplicate', () => {
  it('copies the key on the server: the copy works, and no reply or audit line holds the key or its ciphertext', async () => {
    await h.lifecycle.setVendorKey({ vendor: 'serpent', apiKey: FAKE_KEY }, ACTOR);
    const sealed = String(rowNamed('Serpent Google')?.['encryptedSecret']);

    const copy = await h.lifecycle.duplicate(
      idOf('Serpent Google'),
      { name: 'Serpent Google copy', engineId: 'yahoo' },
      ACTOR,
    );

    const stored = rowNamed('Serpent Google copy');
    expect(JSON.parse(decryptString(String(stored?.['encryptedSecret'])))).toEqual({
      apiKey: FAKE_KEY,
    });
    expect(JSON.stringify(copy)).not.toContain(FAKE_KEY);
    expect(JSON.stringify(copy)).not.toContain(sealed);
    expect(JSON.stringify(h.auditRecord.mock.calls)).not.toContain(FAKE_KEY);
    expect(copy).toMatchObject({ hasSecret: true, enabled: false, vendor: 'serpent' });
    expect(
      (stored?.['publicConfig'] as { mapping: { request: { fixed: { engine: string } } } }).mapping
        .request.fixed.engine,
    ).toBe('yahoo');
  });

  it('a row without a key duplicates without a key and shows "needs key"', async () => {
    const copy = await h.lifecycle.duplicate(
      idOf('Serpent Bing'),
      { name: 'Bing keyless copy' },
      ACTOR,
    );

    expect(copy).toMatchObject({
      hasSecret: false,
      needsKey: true,
      enabled: false,
      status: 'DISABLED',
    });
    expect(rowNamed('Bing keyless copy')?.['encryptedSecret']).toBeNull();
  });

  it('refuses a taken name with 409, an unknown engine, an unknown or archived source', async () => {
    await expect(
      h.lifecycle.duplicate(idOf('Serpent Bing'), { name: 'Serpent Google' }, ACTOR),
    ).rejects.toMatchObject({ code: 'NAME_TAKEN' });
    await expect(
      h.lifecycle.duplicate(idOf('Serpent Bing'), { name: 'Z1', engineId: 'altavista' }, ACTOR),
    ).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
    await expect(
      h.lifecycle.duplicate(idOf('Mojeek'), { name: 'Z2', engineId: 'x' }, ACTOR),
    ).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
    await expect(h.lifecycle.duplicate('missing', { name: 'Z3' }, ACTOR)).rejects.toMatchObject({
      status: 404,
    });
    await h.lifecycle.archive(idOf('Serpent Yahoo'), ACTOR);
    await expect(
      h.lifecycle.duplicate(idOf('Serpent Yahoo'), { name: 'Z4' }, ACTOR),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('Vendor key', () => {
  it('fills every live row of the vendor, only theirs, and says how many', async () => {
    // Mixed rows: a row of the vendor with an older key, a legacy row (no vendor) with its own key, another vendor, an archived row.
    const old = h.prisma.providers.rows.find((row) => row['name'] === 'Serpent News');
    Object.assign(old ?? {}, { encryptedSecret: 'old-sealed', secretVersion: 4 });
    const legacy = await h.prisma.providers.create({
      data: {
        kind: 'SERPAPI',
        name: 'SerpAPI Google (prod)',
        baseUrl: 'https://serpapi.com',
        encryptedSecret: 'prod-sealed',
        secretVersion: 2,
        enabled: true,
      },
    });
    await h.lifecycle.archive(idOf('Serpent Video'), ACTOR);
    const archivedBefore = JSON.stringify(
      rowNamed(
        String(
          h.prisma.providers.rows.find((row) => String(row['name']).includes('archived'))?.['name'],
        ),
      ),
    );
    const mojeekBefore = JSON.stringify(rowNamed('Mojeek'));

    const result = await h.lifecycle.setVendorKey({ vendor: 'serpent', apiKey: NEW_KEY }, ACTOR);

    // 6 search rows + the 11 paid Serpent platform-read rows (ADR-309): one vendor key, all stay OFF.
    expect(result).toEqual({ vendor: 'serpent', updated: 17, enabled: 0, skipped: 0 });
    for (const name of [
      'Serpent Google',
      'Serpent Bing',
      'Serpent Brave',
      'Serpent DuckDuckGo',
      'Serpent Yahoo',
      'Serpent News',
    ]) {
      expect(JSON.parse(decryptString(String(rowNamed(name)?.['encryptedSecret'])))).toEqual({
        apiKey: NEW_KEY,
      });
    }
    expect(rowNamed('Serpent News')?.['secretVersion']).toBe(5);
    expect(legacy['encryptedSecret']).toBe('prod-sealed');
    expect(rowNamed('SerpAPI Google (prod)')?.['encryptedSecret']).toBe('prod-sealed');
    expect(JSON.stringify(rowNamed('Mojeek'))).toBe(mojeekBefore);
    expect(
      JSON.stringify(
        rowNamed(
          String(
            h.prisma.providers.rows.find((row) => String(row['name']).includes('archived'))?.[
              'name'
            ],
          ),
        ),
      ),
    ).toBe(archivedBefore);
    expect(JSON.stringify(result)).not.toContain(NEW_KEY);
    expect(JSON.stringify(h.auditRecord.mock.calls)).not.toContain(NEW_KEY);
  });

  it('only switches rows on when asked, and then only the default plan (Google, Bing, Brave through Serpent)', async () => {
    await h.lifecycle.setVendorKey({ vendor: 'serpent', apiKey: FAKE_KEY }, ACTOR);
    expect(await h.providers.findEnabled()).toHaveLength(0);

    const result = await h.lifecycle.setVendorKey(
      { vendor: 'serpent', apiKey: FAKE_KEY, enableDefaults: true },
      ACTOR,
    );

    expect(result.enabled).toBe(3);
    expect((await h.providers.findEnabled()).map((row) => row.name).sort()).toEqual([
      'Serpent Bing',
      'Serpent Brave',
      'Serpent Google',
    ]);
    expect(rowNamed('Serpent DuckDuckGo')?.['enabled']).toBe(false);
    expect(rowNamed('Serpent Yahoo')?.['enabled']).toBe(false);
  });

  it('answers 404 for a vendor with no live row and changes nothing', async () => {
    await expect(
      h.lifecycle.setVendorKey({ vendor: 'nobody', apiKey: FAKE_KEY }, ACTOR),
    ).rejects.toMatchObject({ status: 404 });
    expect(h.prisma.providers.rows.every((row) => row['encryptedSecret'] === null)).toBe(true);
  });
});

describe('Archive', () => {
  it('keeps the history, discards the key, hides the row and frees the name for the same name again', async () => {
    await h.lifecycle.setVendorKey(
      { vendor: 'serpent', apiKey: FAKE_KEY, enableDefaults: true },
      ACTOR,
    );
    const id = idOf('Serpent Google');
    await h.prisma.runs.create({ data: { providerId: id } });

    const result = await h.lifecycle.archive(id, ACTOR);

    expect(result.id).toBe(id);
    const archived = h.prisma.providers.rows.find((row) => row['id'] === id);
    expect(archived).toMatchObject({ enabled: false, status: 'DISABLED', encryptedSecret: null });
    expect(archived?.['archivedAt']).toBeInstanceOf(Date);
    expect(archived?.['name']).not.toBe('Serpent Google');
    expect(await h.prisma.runs.count({ where: { providerId: id } })).toBe(1);
    expect((await h.providers.list()).map((row) => row.id)).not.toContain(id);
    expect((await h.providers.findEnabled()).map((row) => row.id)).not.toContain(id);

    const again = await h.templateService.createProvider(
      {
        templateId: templateId('serpent-web'),
        name: 'Serpent Google',
        engineId: 'google',
        apiKey: NEW_KEY,
      },
      ACTOR,
    );
    expect(again.name).toBe('Serpent Google');
    expect(again.id).not.toBe(id);
  });

  it('a second archive, an edit or a test of an archived row is a 404', async () => {
    const id = idOf('Mojeek');
    await h.lifecycle.archive(id, ACTOR);

    await expect(h.lifecycle.archive(id, ACTOR)).rejects.toMatchObject({ status: 404 });
    await expect(h.lifecycle.clearCredit(id, ACTOR)).rejects.toMatchObject({ status: 404 });
    await expect(h.lifecycle.usage(id)).rejects.toMatchObject({ status: 404 });
  });

  it('usage says what else depends on the row, with names and counts only', async () => {
    await h.lifecycle.setVendorKey(
      { vendor: 'serpent', apiKey: FAKE_KEY, enableDefaults: true },
      ACTOR,
    );
    await h.prisma.runs.create({ data: { providerId: idOf('Serpent Google') } });
    await h.prisma.runs.create({ data: { providerId: idOf('Serpent Google') } });

    const usage = await h.lifecycle.usage(idOf('Serpent Google'));

    expect(usage.runs).toBe(2);
    expect(usage.sameVendorRows).toContain('Serpent Bing');
    expect(usage.sameVendorRows).not.toContain('Serpent Google');
    expect(usage.onlyAskableProvider).toBe(false);
    expect(JSON.stringify(usage)).not.toContain(FAKE_KEY);
  });

  it('says when the row is the only one search can ask', async () => {
    await h.lifecycle.setVendorKey({ vendor: 'mojeek', apiKey: FAKE_KEY }, ACTOR);
    Object.assign(rowNamed('Mojeek') ?? {}, { enabled: true, status: 'ACTIVE' });

    expect((await h.lifecycle.usage(idOf('Mojeek'))).onlyAskableProvider).toBe(true);
  });
});

describe('Out of credit', () => {
  it('marks the row once per event, skips it, tells the admins once, and keeps the others answering', async () => {
    await h.lifecycle.setVendorKey(
      { vendor: 'serpent', apiKey: FAKE_KEY, enableDefaults: true },
      ACTOR,
    );
    h.auditRecord.mockClear();
    const { GenericHttpFailure, GenericHttpSearchError } =
      await import('../../errors/generic-http-search.error');
    const row = h.prisma.providers.rows.find((candidate) => candidate['name'] === 'Serpent Google');
    const error = new GenericHttpSearchError(
      GenericHttpFailure.OUT_OF_CREDIT,
      'Custom provider search failed: HTTP 402',
      402,
    );

    await Promise.all([
      h.credit.onSearchFailure(row as never, error),
      h.credit.onSearchFailure(row as never, error),
    ]);
    await h.credit.onSearchFailure(row as never, error);

    expect(row?.['creditExhaustedAt']).toBeInstanceOf(Date);
    expect(h.auditRecord).toHaveBeenCalledTimes(1);
    expect(h.auditRecord.mock.calls[0]?.[0]).toBe('search_provider.credit_exhausted');
    expect((await h.providers.findEnabled()).map((r) => r.name).sort()).toEqual([
      'Serpent Bing',
      'Serpent Brave',
    ]);
  });

  it('tells every admin once per vendor outage, with fixed copy and no key, and again after a clear', async () => {
    await h.lifecycle.setVendorKey(
      { vendor: 'serpent', apiKey: FAKE_KEY, enableDefaults: true },
      ACTOR,
    );
    const { GenericHttpFailure, GenericHttpSearchError } =
      await import('../../errors/generic-http-search.error');
    const error = new GenericHttpSearchError(GenericHttpFailure.OUT_OF_CREDIT, 'x', 402);
    const google = rowNamed('Serpent Google');
    const bing = rowNamed('Serpent Bing');

    await Promise.all([
      h.credit.onSearchFailure(google as never, error),
      h.credit.onSearchFailure(bing as never, error),
    ]);

    expect(h.published).toHaveBeenCalledTimes(1);
    const [, payload] = h.published.mock.calls[0] ?? [];
    expect(payload).toMatchObject({
      audience: 'ADMINS',
      kind: 'SEARCH_PROVIDER_OUT_OF_CREDIT',
      link: '/research/providers',
      params: {},
    });
    expect(JSON.stringify(payload)).not.toContain(FAKE_KEY);

    await h.lifecycle.clearCredit(idOf('Serpent Google'), ACTOR);
    await h.lifecycle.clearCredit(idOf('Serpent Bing'), ACTOR);
    await h.credit.onSearchFailure(rowNamed('Serpent Brave') as never, error);
    expect(h.published).toHaveBeenCalledTimes(2);
  });

  it('a broker failure never reaches the search', async () => {
    await h.lifecycle.setVendorKey({ vendor: 'mojeek', apiKey: FAKE_KEY }, ACTOR);
    h.published.mockRejectedValue(new Error('broker down'));
    const { GenericHttpFailure, GenericHttpSearchError } =
      await import('../../errors/generic-http-search.error');

    await expect(
      h.credit.onSearchFailure(
        rowNamed('Mojeek') as never,
        new GenericHttpSearchError(GenericHttpFailure.OUT_OF_CREDIT, 'x', 402),
      ),
    ).resolves.toBeUndefined();
  });

  it('ignores every other failure: a rate limit, a plain error, a 402 from a coded adapter', async () => {
    const { GenericHttpFailure, GenericHttpSearchError } =
      await import('../../errors/generic-http-search.error');
    const row = h.prisma.providers.rows.find((candidate) => candidate['name'] === 'Mojeek');

    await h.credit.onSearchFailure(
      row as never,
      new GenericHttpSearchError(GenericHttpFailure.RATE_LIMITED, 'x', 429),
    );
    await h.credit.onSearchFailure(row as never, new Error('Brave search failed: HTTP 402'));

    expect(row?.['creditExhaustedAt']).toBeNull();
    expect(h.auditRecord).not.toHaveBeenCalled();
  });

  it('a database failure while marking never reaches the search', async () => {
    const { GenericHttpFailure, GenericHttpSearchError } =
      await import('../../errors/generic-http-search.error');
    h.prisma.providers.updateMany = async () => {
      throw new Error('database down');
    };
    const row = h.prisma.providers.rows.find((candidate) => candidate['name'] === 'Mojeek');

    await expect(
      h.credit.onSearchFailure(
        row as never,
        new GenericHttpSearchError(GenericHttpFailure.OUT_OF_CREDIT, 'x', 402),
      ),
    ).resolves.toBeUndefined();
  });

  it('an admin clears the mark and the row is asked again', async () => {
    await h.lifecycle.setVendorKey({ vendor: 'mojeek', apiKey: FAKE_KEY }, ACTOR);
    const row = rowNamed('Mojeek');
    Object.assign(row ?? {}, { enabled: true, status: 'ACTIVE', creditExhaustedAt: new Date() });
    expect(await h.providers.findEnabled()).toHaveLength(0);

    const cleared = await h.lifecycle.clearCredit(idOf('Mojeek'), ACTOR);

    expect(cleared.creditExhaustedAt).toBeNull();
    expect(h.health.reset).toHaveBeenCalledWith(idOf('Mojeek'));
    expect(await h.providers.findEnabled()).toHaveLength(1);
  });
});
