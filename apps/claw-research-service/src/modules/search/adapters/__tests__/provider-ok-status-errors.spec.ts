import { type Mock, vi } from 'vitest';
import type * as SharedUtilities from '@claw/shared-utilities';

import { GenericHttpFailure, GenericHttpSearchError } from '../../errors/generic-http-search.error';
import { SEARCH_PROVIDER_TEMPLATE_SEEDS } from '../../seeds/search-provider-template.seed';
import { publicConfigFor } from '../../utilities/provider-from-template.utility';
import { BraveAdapter } from '../brave.adapter';
import { ExaAdapter } from '../exa.adapter';
import { FirecrawlAdapter } from '../firecrawl.adapter';
import { GenericHttpAdapter } from '../generic-http.adapter';
import { OllamaWebSearchAdapter } from '../ollama-web.adapter';
import type { SearchAdapter } from '../search-adapter.interface';
import { SearxngAdapter } from '../searxng.adapter';
import { SerpApiAdapter } from '../serpapi.adapter';
import { TavilyAdapter } from '../tavily.adapter';
import { FAKE_KEY, jsonResponse, rejectionOf } from './support/generic-http.support';

/**
 * A vendor can answer HTTP 200 and still have failed: a bad key, a spent plan, a blocked account. Read as "no
 * results", that failure would tell a user that nothing exists on the topic. So for every search integration we
 * ship: a 200 that carries an error is a FAILURE, and a 200 that found nothing is an EMPTY answer.
 */
vi.mock('@claw/shared-utilities', async (importOriginal) => {
  const actual = await importOriginal<typeof SharedUtilities>();
  return {
    ...actual,
    pinnedFetch: (input: string | URL, init?: RequestInit): Promise<Response> =>
      globalThis.fetch(input, init),
  };
});

global.fetch = vi.fn();

type Case = {
  name: string;
  adapter: SearchAdapter;
  publicConfig: Record<string, unknown>;
  /** The body this integration answers with when nothing matched. */
  empty: unknown;
};

const SECRET_TEXT = 'account 4711 of owner@vendor.example';

const ERROR_BODIES: ReadonlyArray<[string, unknown]> = [
  ['an error text', { error: `Invalid API key. ${SECRET_TEXT}` }],
  ['an error object', { error: { code: 'FORBIDDEN', message: SECRET_TEXT } }],
  ['success false', { success: false, error: SECRET_TEXT, message: SECRET_TEXT }],
];

const seedCases = SEARCH_PROVIDER_TEMPLATE_SEEDS.flatMap((seed): Case[] => {
  const engines = seed.config.engines ?? [undefined];
  return engines.flatMap((engine): Case[] => {
    const publicConfig = publicConfigFor(seed.config, engine?.id, undefined) ?? {};
    const name = engine === undefined ? seed.slug : `${seed.slug}/${engine.id}`;
    if (seed.kind === 'SERPAPI') {
      return [
        {
          name,
          adapter: new SerpApiAdapter(),
          publicConfig,
          empty: {
            search_metadata: { status: 'Success' },
            error: "Google hasn't returned any results for this query.",
          },
        },
      ];
    }
    if (seed.kind === 'GENERIC_HTTP') {
      return [
        { name, adapter: new GenericHttpAdapter(), publicConfig, empty: emptyOf(publicConfig) },
      ];
    }
    return [];
  });
});

/** The smallest body that puts an empty list where the row's own mapping looks for one. */
function emptyOf(publicConfig: Record<string, unknown>): unknown {
  const mapping = publicConfig['mapping'] as { response: { itemsPath: string } };
  return mapping.response.itemsPath
    .split('.')
    .filter((part) => part !== '')
    .reduceRight<unknown>((inner, part) => (/^\d+$/u.test(part) ? [inner] : { [part]: inner }), []);
}

const cases: Case[] = [
  { name: 'Tavily', adapter: new TavilyAdapter(), publicConfig: {}, empty: { results: [] } },
  { name: 'Exa', adapter: new ExaAdapter(), publicConfig: {}, empty: { results: [] } },
  { name: 'SearXNG', adapter: new SearxngAdapter(), publicConfig: {}, empty: { results: [] } },
  {
    name: 'Firecrawl',
    adapter: new FirecrawlAdapter(),
    publicConfig: {},
    empty: { success: true, data: {} },
  },
  {
    name: 'Brave page passages',
    adapter: new BraveAdapter(),
    publicConfig: {},
    empty: { grounding: { generic: [] }, sources: {} },
  },
  {
    name: 'Brave web search',
    adapter: new BraveAdapter(),
    publicConfig: { llmContext: false },
    empty: { type: 'search', query: { original: 'x' } },
  },
  ...seedCases,
];

const contextFor = (publicConfig: Record<string, unknown>) => ({
  baseUrl: 'https://provider.example',
  credentials: { apiKey: FAKE_KEY },
  publicConfig,
  timeoutMs: 1_000,
});
const request = { query: 'node release', maxResults: 5 };
const answer = (body: unknown): void => {
  (global.fetch as Mock).mockImplementation(() => Promise.resolve(jsonResponse(body)));
};

describe.each(cases)('$name answering HTTP 200', ({ adapter, publicConfig, empty }) => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(ERROR_BODIES)('fails on %s and repeats none of it', async (_label, body) => {
    answer(body);

    const failure = await rejectionOf(adapter.search(request, contextFor(publicConfig)));

    expect(failure.message).toMatch(/search failed/u);
    expect(failure.message).not.toContain('4711');
  });

  it('is an empty answer, not a failure, when nothing matched', async () => {
    answer(empty);

    const { results } = await adapter.search(request, contextFor(publicConfig));

    expect(results).toEqual([]);
  });

  it.each(ERROR_BODIES)('is not healthy on %s', async (_label, body) => {
    answer(body);

    const health = await adapter.healthCheck(contextFor(publicConfig));

    expect(health.healthy).toBe(false);
    expect(health.errorMessage).not.toContain('4711');
  });
});

describe('SerpAPI errors inside a 200', () => {
  const adapter = new SerpApiAdapter();

  it('reads a spent plan as out of credit, so the row is marked and the admins are told', async () => {
    answer({ error: 'Your account has run out of searches.' });

    const failure = await rejectionOf(adapter.search(request, contextFor({})));

    expect(failure).toBeInstanceOf(GenericHttpSearchError);
    expect((failure as GenericHttpSearchError).failure).toBe(GenericHttpFailure.OUT_OF_CREDIT);
  });

  it('fails when the search itself ended in error', async () => {
    answer({ search_metadata: { status: 'Error' }, error: 'We could not complete the search.' });

    await expect(adapter.search(request, contextFor({}))).rejects.toThrow(/search failed/u);
  });

  it('keeps the results when a page carries both a list and a note', async () => {
    answer({ error: 'partial', organic_results: [{ link: 'https://a.example/1', title: 'A' }] });

    const { results } = await adapter.search(request, contextFor({}));

    expect(results.map((row) => row.url)).toEqual(['https://a.example/1']);
  });
});

describe('Ollama web answering HTTP 200 with an error', () => {
  it.each(ERROR_BODIES)('fails on %s', async (_label, body) => {
    answer(body);

    await expect(new OllamaWebSearchAdapter().search(request, contextFor({}))).rejects.toThrow(
      /search failed/u,
    );
  });
});
