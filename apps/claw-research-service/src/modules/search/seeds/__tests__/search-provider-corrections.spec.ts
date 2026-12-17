import { vi } from 'vitest';

import { PLATFORM_READ_TEMPLATE_SEEDS } from '../../../vendor-read/templates/platform-read-templates';
import { SearchProviderCorrectionService } from '../../services/search-provider-correction.service';
import { searchProviderHarness } from '../../services/__tests__/support/search-provider-harness';
import {
  publicConfigFor,
  readTemplateConfig,
} from '../../utilities/provider-from-template.utility';
import { correctedRow } from '../../utilities/provider-correction.utility';
import { PROVIDER_CORRECTIONS } from '../search-provider-corrections';
import { SEARCH_PROVIDER_TEMPLATE_SEEDS } from '../search-provider-template.seed';

const byId = (id: string) => PROVIDER_CORRECTIONS.find((c) => c.id.endsWith(id))!;
const oldNews = {
  mapping: { response: { itemsPath: 'articles', fields: { title: 'title' } }, other: 1 },
};
const oldInstagram = {
  read: { what: 'INSTAGRAM_PROFILE', fields: { publishedAt: 'date', url: 'permalink' } },
};

describe('correctedRow: only a row that still holds the old seeded value exactly', () => {
  it('corrects Serpent News and Instagram, writing only the named fields', () => {
    const news = correctedRow(
      { publicConfig: oldNews, timeoutMs: 15_000 },
      byId('serpent-news-list-path'),
    )!;
    expect(news.publicConfig).toEqual({
      mapping: {
        response: { itemsPath: 'results.articles', fields: { title: 'title' } },
        other: 1,
      },
    });
    expect(news.timeoutMs).toBe(15_000);
    const insta = correctedRow(
      { publicConfig: oldInstagram, timeoutMs: 45_000 },
      byId('serpent-instagram-post-date'),
    )!;
    expect(insta.publicConfig).toEqual({
      read: { what: 'INSTAGRAM_PROFILE', fields: { publishedAt: 'timestamp', url: 'permalink' } },
    });
  });

  it('raises the timeout of a Serpent web row that still has the old 15 seconds, and nothing else', () => {
    const web = correctedRow(
      { publicConfig: { a: 1 }, timeoutMs: 15_000 },
      byId('serpent-web-timeout'),
    )!;
    expect(web).toEqual({ publicConfig: { a: 1 }, timeoutMs: 30_000 });
  });

  it('never touches an edited row: another timeout, another path or another date field', () => {
    expect(
      correctedRow({ publicConfig: {}, timeoutMs: 20_000 }, byId('serpent-web-timeout')),
    ).toBeNull();
    expect(
      correctedRow({ publicConfig: {}, timeoutMs: 45_000 }, byId('serpent-web-timeout')),
    ).toBeNull();
    const edited = { mapping: { response: { itemsPath: 'my.articles' } } };
    expect(
      correctedRow({ publicConfig: edited, timeoutMs: 15_000 }, byId('serpent-news-list-path')),
    ).toBeNull();
    const handDate = { read: { fields: { publishedAt: 'takenAt' } } };
    expect(
      correctedRow({ publicConfig: handDate, timeoutMs: 1 }, byId('serpent-instagram-post-date')),
    ).toBeNull();
  });

  it('is applied once: a corrected row no longer matches, and a row without the path is left alone', () => {
    const first = correctedRow(
      { publicConfig: oldNews, timeoutMs: 1 },
      byId('serpent-news-list-path'),
    )!;
    expect(
      correctedRow(
        { publicConfig: first.publicConfig, timeoutMs: 1 },
        byId('serpent-news-list-path'),
      ),
    ).toBeNull();
    expect(
      correctedRow({ publicConfig: {}, timeoutMs: 1 }, byId('serpent-news-list-path')),
    ).toBeNull();
    expect(
      correctedRow({ publicConfig: null, timeoutMs: 1 }, byId('serpent-news-list-path')),
    ).toBeNull();
  });

  it('does not change its input', () => {
    const input = structuredClone(oldNews);
    correctedRow({ publicConfig: input, timeoutMs: 1 }, byId('serpent-news-list-path'));
    expect(input).toEqual(oldNews);
  });

  it('is all or nothing: a correction with two fields leaves a row alone when one differs', () => {
    const two = {
      id: 'x',
      templateSlug: 't',
      config: [
        { path: 'a', from: 1, to: 2 },
        { path: 'b', from: 1, to: 2 },
      ],
    };
    expect(correctedRow({ publicConfig: { a: 1, b: 9 }, timeoutMs: 1 }, two)).toBeNull();
    expect(correctedRow({ publicConfig: { a: 1, b: 1 }, timeoutMs: 1 }, two)?.publicConfig).toEqual(
      { a: 2, b: 2 },
    );
  });

  it('refuses a path that leads through a forbidden name', () => {
    const bad = {
      id: 'x',
      templateSlug: 't',
      config: [{ path: '__proto__.x', from: undefined, to: 1 }],
    };
    expect(correctedRow({ publicConfig: { a: 1 }, timeoutMs: 1 }, bad)).toBeNull();
  });
});

describe('the corrections table matches the seeds it fixes', () => {
  const slugs = new Set([
    ...SEARCH_PROVIDER_TEMPLATE_SEEDS.map((t) => t.slug),
    ...PLATFORM_READ_TEMPLATE_SEEDS.map((t) => t.slug),
  ]);

  it('names only templates that exist', () => {
    for (const correction of PROVIDER_CORRECTIONS) {
      expect(slugs.has(correction.templateSlug), correction.id).toBe(true);
    }
  });

  it('has unique ids, and no correction that the current seed would trip over (a fresh row is already right)', () => {
    expect(new Set(PROVIDER_CORRECTIONS.map((c) => c.id)).size).toBe(PROVIDER_CORRECTIONS.length);
    const instagram = PLATFORM_READ_TEMPLATE_SEEDS.find(
      (t) => t.slug === 'serpent-instagram-profile',
    )!;
    expect(
      correctedRow(
        { publicConfig: instagram.config.publicConfig, timeoutMs: instagram.timeoutMs },
        byId('serpent-instagram-post-date'),
      ),
    ).toBeNull();
  });

  it('turns the Instagram corrected date into a date the reader can use', () => {
    const instagram = PLATFORM_READ_TEMPLATE_SEEDS.find(
      (t) => t.slug === 'serpent-instagram-profile',
    )!;
    expect(
      (instagram.config.publicConfig['read'] as { fields: { publishedAt: string } }).fields
        .publishedAt,
    ).toBe('timestamp');
  });
});

describe('SearchProviderCorrectionService', () => {
  const rowOf = (over: Record<string, unknown>) => ({
    id: 'r1',
    name: 'Serpent News',
    publicConfig: oldNews,
    timeoutMs: 15_000,
    template: { slug: 'serpent-news' },
    ...over,
  });

  const noTemplates = { findManyBySlugs: vi.fn(async () => []), update: vi.fn() };

  function serviceOf(rows: unknown[]) {
    const repository = {
      findTemplateMadeBySlugs: vi.fn(async () => rows),
      update: vi.fn(async () => ({})),
    };
    return {
      repository,
      service: new SearchProviderCorrectionService(repository as never, noTemplates as never),
    };
  }

  it('writes only the corrected config and timeout of a matching row, nothing else', async () => {
    const { repository, service } = serviceOf([rowOf({})]);
    expect(await service.apply()).toBe(1);
    expect(repository.update).toHaveBeenCalledTimes(1);
    const [id, data] = repository.update.mock.calls[0] as unknown as [
      string,
      Record<string, unknown>,
    ];
    expect(id).toBe('r1');
    expect(Object.keys(data).sort()).toEqual(['publicConfig', 'timeoutMs']);
  });

  it('leaves an edited row, a row of another template and an already corrected row alone', async () => {
    const { repository, service } = serviceOf([
      rowOf({ id: 'edited', publicConfig: { mapping: { response: { itemsPath: 'mine' } } } }),
      rowOf({ id: 'other', template: { slug: 'serper' } }),
      rowOf({
        id: 'done',
        publicConfig: { mapping: { response: { itemsPath: 'results.articles' } } },
      }),
      rowOf({ id: 'none', template: null }),
    ]);
    expect(await service.apply()).toBe(0);
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('asks the repository only for rows made from a template, and a second run does nothing', async () => {
    const row = rowOf({});
    const { repository, service } = serviceOf([row]);
    await service.apply();
    expect(repository.findTemplateMadeBySlugs).toHaveBeenCalledWith(
      expect.arrayContaining(['serpent-web', 'serpent-news', 'serpent-instagram-profile']),
    );
    expect(await service.apply()).toBe(0);
  });

  it('never throws, so a failure cannot stop the service from starting', async () => {
    const { repository, service } = serviceOf([]);
    repository.findTemplateMadeBySlugs.mockRejectedValue(new Error('db down'));
    expect(await service.apply()).toBe(0);
  });
});

describe('corrections of the stored system templates', () => {
  const OLD_NEWS_TEMPLATE = {
    publicConfig: { mapping: { response: { itemsPath: 'articles', fields: { title: 'title' } } } },
  };

  async function setup(over: Record<string, unknown> = {}) {
    const h = searchProviderHarness();
    await h.seed.seed();
    const news = h.prisma.templates.rows.find((r) => r['slug'] === 'serpent-news')!;
    Object.assign(news, { config: structuredClone(OLD_NEWS_TEMPLATE), ...over });
    const web = h.prisma.templates.rows.find((r) => r['slug'] === 'serpent-web')!;
    web['timeoutMs'] = 15_000;
    const service = new SearchProviderCorrectionService(h.providers, h.templates);
    return { h, news, web, service };
  }

  it('corrects an untouched system template once, and a second boot does nothing', async () => {
    const { news, web, service } = await setup();
    expect(await service.apply()).toBe(2);
    expect(
      (news['config'] as typeof OLD_NEWS_TEMPLATE).publicConfig.mapping.response.itemsPath,
    ).toBe('results.articles');
    expect(web['timeoutMs']).toBe(30_000);
    expect(await service.apply()).toBe(0);
  });

  it('leaves an admin-edited template and a non-system template alone', async () => {
    const edited = await setup({
      config: { publicConfig: { mapping: { response: { itemsPath: 'my.list' } } } },
    });
    await edited.service.apply();
    expect(JSON.stringify(edited.news['config'])).toContain('my.list');

    const custom = await setup({ isSystem: false });
    await custom.service.apply();
    expect(JSON.stringify(custom.news['config'])).toContain('"articles"');
  });

  it('makes a new row from the corrected template right', async () => {
    const { h, news, service } = await setup();
    await service.apply();
    const config = readTemplateConfig(news as never)!;
    const publicConfig = publicConfigFor(config, undefined, undefined)!;
    expect(
      (publicConfig['mapping'] as { response: { itemsPath: string } }).response.itemsPath,
    ).toBe('results.articles');
    expect(h.prisma.templates.rows).toContain(news);
  });
});
