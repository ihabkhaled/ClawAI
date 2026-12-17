import { describe, expect, it } from 'vitest';

import { templateConfigSchema } from '../../schemas/template-config.schema';
import { findSecretShapedEntry } from '../../utilities/generic-http-secret-shape.utility';
import {
  genericBaseUrlError,
  parseGenericMapping,
} from '../../utilities/generic-http-config.utility';
import { buildGenericCall, planGenericCalls } from '../../utilities/generic-http-request.utility';
import { genericItems, genericRows } from '../../utilities/generic-http-rows.utility';
import { publicConfigFor } from '../../utilities/provider-from-template.utility';
import { SEARCH_PROVIDER_ROW_SEEDS } from '../search-provider-row.seed';
import { SEARCH_PROVIDER_TEMPLATE_SEEDS } from '../search-provider-template.seed';
import { EXPECTED_ROW_URLS, VENDOR_REPLIES } from './vendor-reply.fixtures';

const FAKE_KEY = 'fake-credential-1';
const generic = SEARCH_PROVIDER_TEMPLATE_SEEDS.filter((seed) => seed.kind === 'GENERIC_HTTP');

/** Every (template, engine) pair a row can be made from; a template with no engines is one pair. */
const pairs = generic.flatMap((seed) =>
  (
    seed.config.engines ?? [{ id: undefined as string | undefined, label: 'default', overlay: {} }]
  ).map((engine) => ({ seed, engineId: engine.id, label: `${seed.slug}/${engine.label}` })),
);

describe('seeded templates', () => {
  it('has unique slugs, readable configs and no secret-shaped value', () => {
    const slugs = SEARCH_PROVIDER_TEMPLATE_SEEDS.map((seed) => seed.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const seed of SEARCH_PROVIDER_TEMPLATE_SEEDS) {
      expect(templateConfigSchema.safeParse(seed.config).success, seed.slug).toBe(true);
      expect(findSecretShapedEntry(seed.config), seed.slug).toBeNull();
      expect(seed.baseUrl.startsWith('https://'), seed.slug).toBe(true);
    }
  });

  it('covers every vendor the plan names', () => {
    const slugs = SEARCH_PROVIDER_TEMPLATE_SEEDS.map((seed) => seed.slug);
    expect(slugs).toEqual(
      expect.arrayContaining([
        'serpent-web',
        'serpent-news',
        'serpent-video',
        'serpapi',
        'brave-search-api',
        'serper',
        'mojeek',
        'dataforseo',
        'custom-blank',
      ]),
    );
    const serpent = SEARCH_PROVIDER_TEMPLATE_SEEDS.find((seed) => seed.slug === 'serpent-web');
    expect((serpent?.config.engines ?? []).map((engine) => engine.id)).toEqual([
      'google',
      'bing',
      'brave',
      'ddg',
      'yahoo',
    ]);
    const serpapi = SEARCH_PROVIDER_TEMPLATE_SEEDS.find((seed) => seed.slug === 'serpapi');
    expect((serpapi?.config.engines ?? []).map((engine) => engine.id)).toEqual([
      'google',
      'bing',
      'yandex',
      'naver',
      'baidu',
      'google_scholar',
      'youtube',
      'pinterest',
    ]);
  });

  it.each(pairs)('$label: a valid mapping on a public https host', ({ seed, engineId }) => {
    const config = publicConfigFor(seed.config, engineId, undefined);
    expect(config).not.toBeNull();
    expect(parseGenericMapping(config)).not.toBeNull();
    expect(genericBaseUrlError(seed.baseUrl)).toBeNull();
  });

  it.each(pairs)(
    '$label: its recorded reply is read by the generic adapter parser',
    ({ seed, engineId }) => {
      const mapping = parseGenericMapping(publicConfigFor(seed.config, engineId, undefined));
      expect(mapping).not.toBeNull();
      if (mapping === null) {
        return;
      }
      const items = genericItems(VENDOR_REPLIES[seed.slug], mapping);
      expect(items).toHaveLength(3);
      const rows = genericRows(items ?? [], mapping);
      // The script address is dropped; the two real rows keep their title, address and snippet.
      expect(rows.map((row) => row.url)).toEqual(
        EXPECTED_ROW_URLS[seed.slug] ?? ['https://one.example/a', 'https://two.example/b'],
      );
      expect(rows[0]?.title).toBe('First page');
      expect(rows[0]?.snippet).toBe('About the first page.');
    },
  );

  it.each(pairs)(
    '$label: the key goes only where the mapping says, and the engine is sent',
    ({ seed, engineId }) => {
      const mapping = parseGenericMapping(publicConfigFor(seed.config, engineId, undefined));
      if (mapping === null) {
        throw new Error('mapping');
      }
      const [step] = planGenericCalls(mapping, { query: 'test words', maxResults: 5 });
      const call = buildGenericCall(mapping, seed.baseUrl, FAKE_KEY, {
        request: { query: 'test words', maxResults: 5 },
        query: 'test words',
        count: step?.count ?? 5,
        pageValue: step?.pageValue ?? null,
      });
      const inUrl = call.url.toString().includes(FAKE_KEY);
      const inHeader = Object.values(call.headers).some((value) => value.includes(FAKE_KEY));
      expect(mapping.auth.in === 'QUERY' ? inUrl : !inUrl).toBe(true);
      expect(mapping.auth.in === 'HEADER' ? inHeader : !inHeader).toBe(true);
      if (seed.slug === 'serpent-web' && engineId !== undefined) {
        const sent = call.url.searchParams.get('engine');
        expect(sent).toBe(engineId);
      }
    },
  );

  it('SerpAPI engines name the engine and the query parameter that engine reads', () => {
    const serpapi = SEARCH_PROVIDER_TEMPLATE_SEEDS.find((seed) => seed.slug === 'serpapi');
    const named = Object.fromEntries(
      (serpapi?.config.engines ?? []).map((engine) => [engine.id, engine.overlay]),
    );
    expect(named['yandex']).toEqual({ engine: 'yandex', queryParam: 'text' });
    expect(named['naver']).toEqual({ engine: 'naver', queryParam: 'query' });
    expect(named['youtube']).toEqual({ engine: 'youtube', queryParam: 'search_query' });
    expect(named['google']).toEqual({ engine: 'google', queryParam: 'q' });
    expect(named['pinterest']).toEqual({ engine: 'pinterest', queryParam: 'q' });
  });
});

describe('seeded provider rows', () => {
  it('have unique names and point at a template and an engine that exist', () => {
    const names = SEARCH_PROVIDER_ROW_SEEDS.map((row) => row.name);
    expect(new Set(names).size).toBe(names.length);
    for (const row of SEARCH_PROVIDER_ROW_SEEDS) {
      const template = SEARCH_PROVIDER_TEMPLATE_SEEDS.find(
        (seed) => seed.slug === row.templateSlug,
      );
      expect(template, row.name).toBeDefined();
      const engines = template?.config.engines ?? [];
      expect(
        engines.length === 0
          ? row.engineId === undefined
          : engines.some((e) => e.id === row.engineId),
        row.name,
      ).toBe(true);
    }
  });

  it('the default plan is Google, Bing and Brave through Serpent; DuckDuckGo and Yahoo are off', () => {
    const on = SEARCH_PROVIDER_ROW_SEEDS.filter((row) => row.defaultOn).map((row) => row.name);
    expect(on).toEqual(['Serpent Google', 'Serpent Bing', 'Serpent Brave']);
  });
});
