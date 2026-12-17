import { describe, expect, it } from 'vitest';

import { SERPAPI_ENGINES } from '../../../../common/constants/serpapi-engines.constants';
import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { PROVIDER_KIND_CATALOGUE } from '../../constants/provider-kinds.catalogue';
import {
  findProviderKind,
  providerKindDetails,
  providerKindSummaries,
  providerScore,
} from '../provider-kind-catalogue.utility';

/** What the two static maps in `search.constants.ts` held before the catalogue replaced them. */
const OLD_DEFAULT = new Map<string, number>([
  ['EXA', 100],
  ['BRAVE', 90],
  ['TAVILY', 80],
  ['SERPAPI', 70],
  ['FIRECRAWL', 65],
  ['SEARXNG', 60],
  ['OLLAMA_WEB', 50],
]);
const OLD_FETCH_EXTRACT = new Map<string, number>([
  ['FIRECRAWL', 100],
  ['EXA', 90],
  ['BRAVE', 80],
  ['TAVILY', 70],
  ['SERPAPI', 60],
  ['SEARXNG', 50],
  ['OLLAMA_WEB', 40],
]);
const OLD_URLS = new Map<string, string>([
  ['EXA', 'https://api.exa.ai'],
  ['FIRECRAWL', 'https://api.firecrawl.dev'],
  ['BRAVE', 'https://api.search.brave.com'],
  ['SERPAPI', 'https://serpapi.com'],
  ['TAVILY', 'https://api.tavily.com'],
  ['OLLAMA_WEB', 'https://ollama.com'],
  ['SEARXNG', 'https://searx.example.com'],
  ['GENERIC_HTTP', ''],
]);

const row = (kind: string, publicConfig: unknown = {}) => ({ kind, publicConfig }) as never;

describe('the provider kinds catalogue', () => {
  it('describes every SearchProviderKind exactly once', () => {
    const kinds = PROVIDER_KIND_CATALOGUE.map((entry) => entry.kind).sort();

    expect(kinds).toEqual(Object.values(SearchProviderKind).sort());
  });

  it.each([...OLD_URLS])('%s keeps its old default address', (kind, url) => {
    expect(findProviderKind(kind)?.defaultBaseUrl).toBe(url);
  });

  it.each([...OLD_DEFAULT])('%s ranks %i in AUTO, as before', (kind, score) => {
    expect(providerScore(row(kind), false)).toBe(score);
  });

  it.each([...OLD_FETCH_EXTRACT])('%s ranks %i for fetch/extract, as before', (kind, score) => {
    expect(providerScore(row(kind), true)).toBe(score);
  });

  it('a kind with no old score (GENERIC_HTTP) and an unknown kind rank 10, as before', () => {
    expect(providerScore(row('GENERIC_HTTP'), false)).toBe(10);
    expect(providerScore(row('FUTURE_KIND'), true)).toBe(10);
  });

  it('a row may carry its own score; a bad one is ignored', () => {
    expect(providerScore(row('EXA', { score: 5 }), false)).toBe(5);
    expect(providerScore(row('EXA', { fetchExtractScore: 1 }), true)).toBe(1);
    expect(providerScore(row('EXA', { score: 5 }), true)).toBe(90);
    for (const bad of [-1, 1001, 1.5, '7', null]) {
      expect(providerScore(row('EXA', { score: bad }), false)).toBe(100);
    }
    expect(providerScore(row('EXA', null), false)).toBe(100);
  });

  it('the user view has labels and brands only: no address, no key rule, no config', () => {
    const summaries = providerKindSummaries();

    expect(summaries).toHaveLength(PROVIDER_KIND_CATALOGUE.length);
    for (const summary of summaries) {
      expect(Object.keys(summary).sort()).toEqual(['brand', 'kind', 'label', 'purpose']);
    }
  });

  it('a custom HTTP provider is told it takes a mapping', () => {
    expect(findProviderKind('GENERIC_HTTP')?.fields.map((field) => field.key)).toContain('mapping');
  });

  it('the admin view carries the write helpers, SERPAPI with its budget fields', () => {
    const serp = providerKindDetails().find((entry) => entry.kind === SearchProviderKind.SERPAPI);

    expect(serp?.fields.map((field) => field.key)).toEqual(
      expect.arrayContaining(['googleMaxQueriesPerRun', 'googleMaxPages', 'expansion', 'score']),
    );
    expect(serp?.engines.map((engine) => engine.engine)).toEqual([...SERPAPI_ENGINES.keys()]);
    expect(serp?.engines.find((engine) => engine.engine === 'yandex')).toEqual({
      engine: 'yandex',
      label: 'Yandex',
      queryParam: 'text',
      resultsKey: 'organic_results',
      pagingStyle: 'PAGE',
      supportsCountry: false,
      supportsLanguage: false,
    });
    expect(
      providerKindDetails()
        .filter((entry) => entry.kind !== SearchProviderKind.SERPAPI)
        .every((entry) => entry.engines.length === 0),
    ).toBe(true);
    expect(findProviderKind('OLLAMA_WEB')?.key).toBe('OPTIONAL');
    expect(findProviderKind('EXA')?.key).toBe('REQUIRED');
  });
});
