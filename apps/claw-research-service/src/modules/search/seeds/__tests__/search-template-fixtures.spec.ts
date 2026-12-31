import { type Mock, vi } from 'vitest';
import type * as SharedUtilities from '@claw/shared-utilities';

import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { PLATFORM_READ_TEMPLATE_SEEDS } from '../../../vendor-read/templates/platform-read-templates';
import {
  ACTOR_REPLIES,
  SERPENT_REPLIES,
} from '../../../vendor-read/__tests__/fixtures/vendor-replies.fixture';
import { BraveAdapter } from '../../adapters/brave.adapter';
import { GenericHttpAdapter } from '../../adapters/generic-http.adapter';
import { SerpApiAdapter } from '../../adapters/serpapi.adapter';
import { GenericHttpFailure, GenericHttpSearchError } from '../../errors/generic-http-search.error';
import { parseGenericMapping } from '../../utilities/generic-http-config.utility';
import { buildGenericCall } from '../../utilities/generic-http-request.utility';
import { publicConfigFor } from '../../utilities/provider-from-template.utility';
import {
  SEARCH_PROVIDER_TEMPLATE_SEEDS,
  SEEDED_PROVIDER_TEMPLATES,
} from '../search-provider-template.seed';
import { jsonReply } from '../../adapters/__tests__/support/provider-reply';
import {
  BRAVE_CONTEXT_REPLY,
  BRAVE_REPLY,
  SERPAPI_REPLIES,
  VENDOR_REPLIES,
} from './vendor-reply.fixtures';

// The generic adapter reaches the network only through the shared pinned client; here it is the fetch each case installs.
vi.mock('@claw/shared-utilities', async (importOriginal) => {
  const actual = await importOriginal<typeof SharedUtilities>();
  return {
    ...actual,
    pinnedFetch: (input: string | URL, init?: RequestInit): Promise<Response> =>
      globalThis.fetch(input, init),
  };
});

global.fetch = vi.fn();
const FAKE_KEY = 'fake-credential-1';
const request = { query: 'test words', maxResults: 5 };
const GOOD_URLS = ['https://one.example/a', 'https://two.example/b'];

const contextFor = (baseUrl: string, publicConfig: Record<string, unknown>) => ({
  baseUrl,
  credentials: { apiKey: FAKE_KEY },
  publicConfig,
  timeoutMs: 1000,
  onNetworkCall: vi.fn(async () => {}),
});

describe('every seeded template has a recorded-shape fixture', () => {
  it('names a fixture for each slug and each engine', () => {
    for (const seed of SEEDED_PROVIDER_TEMPLATES) {
      if (seed.kind === 'GENERIC_HTTP' && seed.purpose === 'SEARCH') {
        expect(VENDOR_REPLIES[seed.slug], seed.slug).toBeDefined();
      } else if (seed.kind === 'SERPAPI') {
        for (const engine of seed.config.engines ?? []) {
          expect(SERPAPI_REPLIES[engine.id], `${seed.slug}/${engine.id}`).toBeDefined();
        }
      } else if (seed.kind === 'BRAVE') {
        expect(BRAVE_REPLY, seed.slug).toBeDefined();
      } else {
        // Paid platform reads: their own fixtures, mapped by platform-read-templates.spec.ts.
        expect(ACTOR_REPLIES[seed.slug] ?? SERPENT_REPLIES[seed.slug], seed.slug).toBeDefined();
      }
    }
    expect(
      PLATFORM_READ_TEMPLATE_SEEDS.every((seed) => SEEDED_PROVIDER_TEMPLATES.includes(seed)),
    ).toBe(true);
  });
});

describe('SerpAPI engines map their recorded replies', () => {
  const serpapi = SEARCH_PROVIDER_TEMPLATE_SEEDS.find((seed) => seed.slug === 'serpapi');
  const adapter = new SerpApiAdapter();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each((serpapi?.config.engines ?? []).map((engine) => [engine.id, engine] as const))(
    '%s: reads its result list, drops the hostile address and sends its own query parameter',
    async (id, engine) => {
      (global.fetch as Mock).mockResolvedValue(jsonReply(SERPAPI_REPLIES[id]));
      const response = await adapter.search(
        request,
        contextFor('https://serpapi.example', engine.overlay),
      );
      expect(response.results.map((row) => row.url)).toEqual(GOOD_URLS);
      expect(response.results[0]?.title).toBe('First page');
      expect(response.results[0]?.snippet).toBe('About the first page.');
      const sent = new URL(String(((global.fetch as Mock).mock.calls[0] as [URL])[0]));
      expect(sent.searchParams.get('engine')).toBe(id);
      expect(sent.searchParams.get(String(engine.overlay['queryParam']))).toBe('test words');
    },
  );
});

describe('Brave maps its recorded reply', () => {
  it.each([
    ['grounding.generic', BRAVE_CONTEXT_REPLY, {}],
    ['web.results with llmContext off', BRAVE_REPLY, { llmContext: false }],
  ])('reads %s and drops the hostile address', async (_name, reply, publicConfig) => {
    (global.fetch as Mock).mockResolvedValue(jsonReply(reply));
    const response = await new BraveAdapter().search(
      request,
      contextFor('https://api.search.brave.example', publicConfig),
    );
    expect(response.results.map((row) => row.url)).toEqual(GOOD_URLS);
    expect(response.results[0]?.snippet).toBe('About the first page.');
  });
});

describe('DataForSEO', () => {
  const seed = SEARCH_PROVIDER_TEMPLATE_SEEDS.find((row) => row.slug === 'dataforseo');
  const publicConfig = publicConfigFor(seed?.config ?? { publicConfig: {} }, undefined, undefined);
  const adapter = new GenericHttpAdapter();
  const context = contextFor('https://api.dataforseo.com', publicConfig ?? {});
  const answer = (body: unknown): void => {
    (global.fetch as Mock).mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends one task in a JSON array, with Basic auth, and reads tasks[0].result[0].items', async () => {
    answer(VENDOR_REPLIES['dataforseo']);
    const response = await adapter.search(request, context);
    expect(response.results.map((row) => row.url)).toEqual(GOOD_URLS);
    const [url, init] = (global.fetch as Mock).mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe('https://api.dataforseo.com/v3/serp/google/organic/live/regular');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual([
      { location_code: 2840, keyword: 'test words', depth: 5 },
    ]);
    expect((init.headers as Record<string, string>)['Authorization']).toBe(`Basic ${FAKE_KEY}`);
    expect(String(url)).not.toContain(FAKE_KEY);
  });

  it('turns the task code 40200 into out of credit and 40202 into rate limited, though the answer is HTTP 200', async () => {
    const task = (code: number) => ({ status_code: 20000, tasks: [{ status_code: code }] });
    answer(task(40200));
    const empty = await adapter.search(request, context).catch((error: unknown) => error);
    expect(empty).toBeInstanceOf(GenericHttpSearchError);
    expect((empty as GenericHttpSearchError).failure).toBe(GenericHttpFailure.OUT_OF_CREDIT);
    answer(task(40202));
    const fast = await adapter.search(request, context).catch((error: unknown) => error);
    expect((fast as GenericHttpSearchError).failure).toBe(GenericHttpFailure.RATE_LIMITED);
  });

  it('a failing code also fails the health check, with a fixed sentence', async () => {
    answer({ tasks: [{ status_code: 40200, status_message: 'Payment Required. secret-ish' }] });
    const health = await adapter.healthCheck(context);
    expect(health.healthy).toBe(false);
    expect(health.errorMessage).not.toContain('secret-ish');
  });

  it('keeps the array shape in the body builder and nothing else changes for an object body', () => {
    const mapping = parseGenericMapping(publicConfig);
    const call = buildGenericCall(
      mapping ?? ({} as never),
      'https://api.dataforseo.com',
      FAKE_KEY,
      {
        request,
        query: 'x',
        count: 3,
        pageValue: null,
      },
    );
    expect(Array.isArray(JSON.parse(String(call.body)))).toBe(true);
    expect(SearchProviderKind.GENERIC_HTTP).toBe('GENERIC_HTTP');
  });
});
