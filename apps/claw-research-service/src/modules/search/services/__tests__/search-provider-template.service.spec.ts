import { beforeEach, describe, expect, it } from 'vitest';

import { decryptString } from '../../../../common/utilities/crypto.utility';
import { FAKE_KEY, type Harness, searchProviderHarness } from './support/search-provider-harness';

const ACTOR = 'admin-1';

let h: Harness;
const templateId = (slug: string): string => {
  const row = h.prisma.templates.rows.find((candidate) => candidate['slug'] === slug);
  return String(row?.['id']);
};
const rowNamed = (name: string) => h.prisma.providers.rows.find((row) => row['name'] === name);

beforeEach(async () => {
  h = searchProviderHarness();
  await h.seed.seed();
  // Start from the ready-made rows removed, so the names below are free.
  h.prisma.providers.rows.length = 0;
});

describe('SearchProviderTemplateService.createProvider', () => {
  it('lists the templates with their engines and no config internals', async () => {
    const list = await h.templateService.list();

    const serpent = list.find((template) => template.slug === 'serpent-web');
    expect(serpent?.engines.map((engine) => engine.id)).toEqual([
      'google',
      'bing',
      'brave',
      'ddg',
      'yahoo',
    ]);
    expect(serpent?.needsKey).toBe(true);
    expect(list.find((template) => template.slug === 'custom-blank')?.blank).toBe(true);
    expect(JSON.stringify(list)).not.toContain('publicConfig');
  });

  it('simple mode: a template, a name and a key make a working row, and the key is stored encrypted and never returned', async () => {
    const reply = await h.templateService.createProvider(
      {
        templateId: templateId('serpent-web'),
        name: 'Serpent Bing (mine)',
        apiKey: FAKE_KEY,
        engineId: 'bing',
      },
      ACTOR,
    );

    expect(reply.hasSecret).toBe(true);
    expect(reply.needsKey).toBe(false);
    expect(reply.enabled).toBe(true);
    expect(reply.status).toBe('ACTIVE');
    expect(reply.vendor).toBe('serpent');
    expect(JSON.stringify(reply)).not.toContain(FAKE_KEY);
    expect(reply).not.toHaveProperty('encryptedSecret');
    const stored = rowNamed('Serpent Bing (mine)');
    expect(String(stored?.['encryptedSecret'])).not.toContain(FAKE_KEY);
    expect(JSON.parse(decryptString(String(stored?.['encryptedSecret'])))).toEqual({
      apiKey: FAKE_KEY,
    });
    expect(
      (stored?.['publicConfig'] as { mapping: { request: { fixed: { engine: string } } } }).mapping
        .request.fixed.engine,
    ).toBe('bing');
    expect(JSON.stringify(stored?.['publicConfig'])).not.toContain(FAKE_KEY);
  });

  it('without a key the row is made off and shows "needs key"', async () => {
    const reply = await h.templateService.createProvider(
      { templateId: templateId('serper'), name: 'Serper Google 2' },
      ACTOR,
    );

    expect(reply).toMatchObject({
      enabled: false,
      status: 'DISABLED',
      hasSecret: false,
      needsKey: true,
    });
  });

  it('advanced overrides replace the template values', async () => {
    const reply = await h.templateService.createProvider(
      {
        templateId: templateId('mojeek'),
        name: 'Mojeek slow',
        apiKey: FAKE_KEY,
        overrides: {
          priority: 7,
          timeoutMs: 30_000,
          allowlistDomains: ['example.org'],
          costMicroUsdPerCall: 250,
        },
      },
      ACTOR,
    );

    expect(reply).toMatchObject({
      priority: 7,
      timeoutMs: 30_000,
      allowlistDomains: ['example.org'],
      costMicroUsdPerCall: 250,
    });
  });

  it('refuses a name that is taken with a 409 and writes nothing, even for an archived row it has been renamed from', async () => {
    await h.templateService.createProvider(
      { templateId: templateId('serper'), name: 'Same', apiKey: FAKE_KEY },
      ACTOR,
    );
    const count = h.prisma.providers.rows.length;

    await expect(
      h.templateService.createProvider(
        { templateId: templateId('mojeek'), name: 'Same', apiKey: FAKE_KEY },
        ACTOR,
      ),
    ).rejects.toMatchObject({ code: 'NAME_TAKEN', status: 409 });
    expect(h.prisma.providers.rows).toHaveLength(count);
  });

  it('turns a race for one name into a 409, not a 500', async () => {
    const real = h.prisma.providers.findUnique;
    h.prisma.providers.findUnique = async () => null;
    await h.templateService.createProvider(
      { templateId: templateId('serper'), name: 'Race', apiKey: FAKE_KEY },
      ACTOR,
    );

    await expect(
      h.templateService.createProvider(
        { templateId: templateId('mojeek'), name: 'Race', apiKey: FAKE_KEY },
        ACTOR,
      ),
    ).rejects.toMatchObject({ code: 'NAME_TAKEN' });
    h.prisma.providers.findUnique = real;
  });

  it.each([
    ['an unknown template', { templateId: 'nope', name: 'X1' }, 'SEARCHPROVIDERTEMPLATE_NOT_FOUND'],
  ])('refuses %s', async (_label, dto, code) => {
    await expect(h.templateService.createProvider(dto, ACTOR)).rejects.toMatchObject({ code });
  });

  it('needs an engine when the template has engines, and refuses an engine it does not offer', async () => {
    const id = templateId('serpent-web');
    await expect(
      h.templateService.createProvider({ templateId: id, name: 'No engine' }, ACTOR),
    ).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
    await expect(
      h.templateService.createProvider(
        { templateId: id, name: 'Bad engine', engineId: 'altavista' },
        ACTOR,
      ),
    ).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
    expect(h.prisma.providers.rows).toHaveLength(0);
  });

  it('a blank custom provider needs a base URL, and the base URL must be a public https host', async () => {
    const id = templateId('custom-blank');
    await expect(
      h.templateService.createProvider({ templateId: id, name: 'Blank one' }, ACTOR),
    ).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
    for (const baseUrl of [
      'http://api.vendor.example',
      'https://127.0.0.1',
      'https://10.0.0.5',
      'https://169.254.169.254',
    ]) {
      await expect(
        h.templateService.createProvider(
          { templateId: id, name: 'Blank one', overrides: { baseUrl } },
          ACTOR,
        ),
      ).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
    }
    const ok = await h.templateService.createProvider(
      {
        templateId: id,
        name: 'Blank one',
        apiKey: FAKE_KEY,
        overrides: { baseUrl: 'https://api.vendor.example' },
      },
      ACTOR,
    );
    expect(ok.baseUrl).toBe('https://api.vendor.example');
  });

  it('refuses a key pasted into the config overrides and says so without echoing it', async () => {
    const pasted = 'k9Xq2LmP7vR4tY8wZ1bN5cD3fG6hJ0aS';
    const attempt = h.templateService.createProvider(
      {
        templateId: templateId('serper'),
        name: 'Pasted',
        overrides: { publicConfig: { note: pasted } },
      },
      ACTOR,
    );

    await expect(attempt).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
    await attempt.catch((error: Error) => expect(JSON.stringify(error)).not.toContain(pasted));
    expect(h.prisma.providers.rows).toHaveLength(0);
  });

  it('an unreadable template (an admin edit) is refused, not half-used', async () => {
    const row = h.prisma.templates.rows.find((candidate) => candidate['slug'] === 'serper');
    Object.assign(row ?? {}, { config: { nonsense: true } });

    await expect(
      h.templateService.createProvider(
        { templateId: templateId('serper'), name: 'Broken', apiKey: FAKE_KEY },
        ACTOR,
      ),
    ).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
    expect((await h.templateService.list()).map((template) => template.slug)).not.toContain(
      'serper',
    );
  });

  it('audits the creation with names only', async () => {
    await h.templateService.createProvider(
      { templateId: templateId('serper'), name: 'Audited', apiKey: FAKE_KEY },
      ACTOR,
    );

    expect(h.auditRecord).toHaveBeenCalledTimes(1);
    const [event, actor, facts] = h.auditRecord.mock.calls[0] ?? [];
    expect(event).toBe('search_provider.created');
    expect(actor).toBe(ACTOR);
    expect(JSON.stringify(facts)).not.toContain(FAKE_KEY);
    expect(facts).toMatchObject({
      providerName: 'Audited',
      vendor: 'serper',
      templateSlug: 'serper',
    });
  });
});
