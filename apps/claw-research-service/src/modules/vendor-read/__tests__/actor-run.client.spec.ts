import { afterEach, beforeEach, vi } from 'vitest';
import type * as SharedUtilities from '@claw/shared-utilities';

import { ActorRunClient } from '../clients/actor-run.client';
import { VendorReadError, VendorReadFailure } from '../types/vendor-read-error';
import { FAKE_KEY, jsonResponse } from './support/vendor-read.support';

// The client reaches the network only through the shared pinned client; here it is the fetch each spec installs.
vi.mock('@claw/shared-utilities', async (importOriginal) => {
  const actual = await importOriginal<typeof SharedUtilities>();
  return {
    ...actual,
    pinnedFetch: (input: string | URL, init?: RequestInit): Promise<Response> =>
      globalThis.fetch(input, init),
  };
});

const ACTOR = {
  actorId: 'apidojo/tweet-scraper',
  input: { searchTerms: ['{{query}}'], maxItems: '{{limit}}' },
  fields: { url: 'url', text: 'text' },
  maxItems: 20,
  maxChargeUsd: 0.1,
};
const SETTINGS = { runTimeoutSeconds: 30, pollIntervalMs: 1_000, callTimeoutMs: 20_000, limit: 10 };
const RUN_ID = 'runAAAAAAAAAA1';
const DATASET = 'datasetBBBBBB1';

const run = (status: string, usageTotalUsd?: number): unknown => ({
  data: {
    id: RUN_ID,
    status,
    defaultDatasetId: DATASET,
    ...(usageTotalUsd === undefined ? {} : { usageTotalUsd }),
  },
});

type Route = (url: URL, init: RequestInit) => Response | Promise<Response>;

function install(route: Route): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) =>
    route(new URL(String(input)), init ?? {}),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const callsOf = (
  mock: ReturnType<typeof vi.fn>,
): Array<{ method: string; path: string; url: URL; body: string | null }> =>
  mock.mock.calls.map(([url, init]) => {
    const parsed = new URL(String(url));
    return {
      method: (init as RequestInit).method ?? 'GET',
      path: parsed.pathname,
      url: parsed,
      body: ((init as RequestInit).body as string | null) ?? null,
    };
  });

describe('ActorRunClient lifecycle', () => {
  let client: ActorRunClient;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    client = new ActorRunClient();
    // A poll "waits" by moving the clock; no real time passes.
    client.sleep = async (ms) => {
      vi.setSystemTime(Date.now() + ms);
    };
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('starts, polls until it succeeds, reads the dataset and reports the charge', async () => {
    let polls = 0;
    const mock = install((url, init) => {
      if (init.method === 'POST') return jsonResponse(run('RUNNING'));
      if (url.pathname.startsWith('/v2/actor-runs/')) {
        polls += 1;
        return jsonResponse(run(polls < 3 ? 'RUNNING' : 'SUCCEEDED', 0.0123));
      }
      return jsonResponse([{ url: 'https://x.com/a/status/1', text: 'hello' }]);
    });
    const out = await client.run(FAKE_KEY, ACTOR, 'climate change', SETTINGS);
    expect(out.items).toEqual([{ url: 'https://x.com/a/status/1', text: 'hello' }]);
    expect(out.costMicroUsd).toBe(12_300);
    const calls = callsOf(mock);
    expect(calls[0]?.path).toBe('/v2/acts/apidojo~tweet-scraper/runs');
    expect(calls.at(-2)?.path).toBe(`/v2/datasets/${DATASET}/items`);
    expect(calls.at(-1)?.path).toBe(`/v2/actor-runs/${RUN_ID}`);
    expect(polls).toBe(4);
  });

  it('books the charge the vendor posts only after the run has ended', async () => {
    let reads = 0;
    install((url, init) => {
      if (init.method === 'POST') return jsonResponse(run('RUNNING'));
      if (url.pathname.startsWith('/v2/actor-runs/')) {
        reads += 1;
        return jsonResponse(run('SUCCEEDED', reads === 1 ? 0 : 0.00605));
      }
      return jsonResponse([{ url: 'https://x.com/a/status/1', text: 'hello' }]);
    });
    const out = await client.run(FAKE_KEY, ACTOR, 'q', SETTINGS);
    expect(out.costMicroUsd).toBe(6_050);
  });

  it('keeps the results and books the run cap when the settled charge cannot be read', async () => {
    let reads = 0;
    install((url, init) => {
      if (init.method === 'POST') return jsonResponse(run('RUNNING'));
      if (url.pathname.startsWith('/v2/actor-runs/')) {
        reads += 1;
        return reads === 1 ? jsonResponse(run('SUCCEEDED', 0)) : jsonResponse({}, 500);
      }
      return jsonResponse([{ url: 'https://x.com/a/status/1', text: 'hello' }]);
    });
    const out = await client.run(FAKE_KEY, ACTOR, 'q', SETTINGS);
    expect(out.items).toHaveLength(1);
    expect(out.costMicroUsd).toBe(100_000);
  });

  it('sends the money cap, the run limit and the words as a JSON value, and the key only in a header', async () => {
    const mock = install((_url, init) =>
      init.method === 'POST' ? jsonResponse(run('SUCCEEDED', 0)) : jsonResponse([]),
    );
    await client.run(FAKE_KEY, ACTOR, 'a "quoted" {{limit}} phrase', SETTINGS);
    const start = callsOf(mock)[0];
    expect(start?.url.searchParams.get('maxTotalChargeUsd')).toBe('0.1');
    expect(start?.url.searchParams.get('timeout')).toBe('30');
    expect(start?.url.searchParams.get('maxItems')).toBe('10');
    expect(JSON.parse(start?.body ?? '{}')).toEqual({
      searchTerms: ['a "quoted" {{limit}} phrase'],
      maxItems: 10,
    });
    for (const call of mock.mock.calls) {
      expect(String(call[0])).not.toContain(FAKE_KEY);
      expect((call[1] as RequestInit).redirect).toBe('error');
      expect(((call[1] as RequestInit).headers as Record<string, string>)['Authorization']).toBe(
        `Bearer ${FAKE_KEY}`,
      );
    }
  });

  it('aborts a slow run at its time, and books the charge so far (timed out)', async () => {
    const mock = install((url, init) => {
      if (url.pathname.endsWith('/abort')) return jsonResponse(run('ABORTING', 0.02));
      if (init.method === 'POST') return jsonResponse(run('RUNNING'));
      return jsonResponse(run('RUNNING', 0.01));
    });
    const failure = await client
      .run(FAKE_KEY, ACTOR, 'q', { ...SETTINGS, runTimeoutSeconds: 5 })
      .catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(VendorReadError);
    expect((failure as VendorReadError).failure).toBe(VendorReadFailure.TIMED_OUT);
    expect((failure as VendorReadError).costMicroUsd).toBe(20_000);
    expect(callsOf(mock).some((c) => c.path === `/v2/actor-runs/${RUN_ID}/abort`)).toBe(true);
    // Never an endless loop: a bounded number of polls for 5 s at 1 s each.
    expect(mock.mock.calls.length).toBeLessThan(12);
  });

  it('reports a failed run and an aborted run, never reads their dataset', async () => {
    for (const [status, failure] of [
      ['FAILED', VendorReadFailure.RUN_FAILED],
      ['ABORTED', VendorReadFailure.ABORTED],
      ['TIMED-OUT', VendorReadFailure.RUN_FAILED],
    ] as const) {
      const mock = install((_url, init) =>
        init.method === 'POST' ? jsonResponse(run('RUNNING')) : jsonResponse(run(status, 0.001)),
      );
      const error = (await client
        .run(FAKE_KEY, ACTOR, 'q', SETTINGS)
        .catch((e: unknown) => e)) as VendorReadError;
      expect(error.failure).toBe(failure);
      expect(callsOf(mock).some((c) => c.path.includes('/datasets/'))).toBe(false);
    }
  });

  it('holds the cap as the charge when the vendor reports none', async () => {
    install((_url, init) =>
      init.method === 'POST' ? jsonResponse(run('RUNNING')) : jsonResponse(run('FAILED')),
    );
    const error = (await client
      .run(FAKE_KEY, ACTOR, 'q', SETTINGS)
      .catch((e: unknown) => e)) as VendorReadError;
    expect(error.costMicroUsd).toBe(100_000);
  });

  it('refuses a huge dataset by its byte size and stops the run', async () => {
    const mock = install((url, init) => {
      if (url.pathname.endsWith('/abort')) return jsonResponse(run('ABORTED', 0.01));
      if (init.method === 'POST') return jsonResponse(run('SUCCEEDED', 0.01));
      if (url.pathname.startsWith('/v2/datasets/')) {
        return new Response(JSON.stringify([{ text: 'x'.repeat(5 * 1024 * 1024) }]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return jsonResponse(run('SUCCEEDED', 0.01));
    });
    const error = (await client
      .run(FAKE_KEY, ACTOR, 'q', SETTINGS)
      .catch((e: unknown) => e)) as VendorReadError;
    expect(error.failure).toBe(VendorReadFailure.TOO_LARGE);
    expect(
      callsOf(mock)
        .find((c) => c.path.includes('/datasets/'))
        ?.url.searchParams.get('limit'),
    ).toBe('10');
  });

  it('names the kind of refusal of a refused start, never the vendor text', async () => {
    install(() =>
      jsonResponse(
        {
          error: {
            type: 'max-total-charge-usd-below-minimum',
            message: `below ${FAKE_KEY} minimum`,
          },
        },
        400,
      ),
    );
    const error = (await client
      .run(FAKE_KEY, ACTOR, 'q', SETTINGS)
      .catch((e: unknown) => e)) as VendorReadError;
    expect(error.message).toBe(
      'Actor provider failed: HTTP 400 (max-total-charge-usd-below-minimum)',
    );
    install(() => jsonResponse({ error: { type: 'a b <script>', message: 'x' } }, 400));
    const odd = (await client
      .run(FAKE_KEY, ACTOR, 'q', SETTINGS)
      .catch((e: unknown) => e)) as VendorReadError;
    expect(odd.message).toBe('Actor provider failed: HTTP 400');
  });

  it('maps 402, 429 and 401 to fixed sentences that name only the status', async () => {
    for (const [status, failure, text] of [
      [402, VendorReadFailure.OUT_OF_CREDIT, 'HTTP 402'],
      [429, VendorReadFailure.RATE_LIMITED, 'HTTP 429'],
      [401, VendorReadFailure.REJECTED, 'HTTP 401'],
    ] as const) {
      install(() => jsonResponse({ error: { message: `secret ${FAKE_KEY} detail` } }, status));
      const error = (await client
        .run(FAKE_KEY, ACTOR, 'q', SETTINGS)
        .catch((e: unknown) => e)) as VendorReadError;
      expect(error.failure).toBe(failure);
      expect(error.message).toContain(text);
      expect(error.message).not.toContain(FAKE_KEY);
      expect(error.message).not.toContain('detail');
    }
  });

  it('refuses an unreadable start answer, a bad run id and a dataset that is not a list', async () => {
    install(() => jsonResponse({ data: { status: 'RUNNING', id: '../../x' } }));
    expect(
      (
        (await client
          .run(FAKE_KEY, ACTOR, 'q', SETTINGS)
          .catch((e: unknown) => e)) as VendorReadError
      ).failure,
    ).toBe(VendorReadFailure.UNREADABLE);
    install((url, init) =>
      init.method === 'POST' || url.pathname.startsWith('/v2/actor-runs/')
        ? jsonResponse(run('SUCCEEDED', 0))
        : jsonResponse({ not: 'a list' }),
    );
    expect(
      (
        (await client
          .run(FAKE_KEY, ACTOR, 'q', SETTINGS)
          .catch((e: unknown) => e)) as VendorReadError
      ).failure,
    ).toBe(VendorReadFailure.UNREADABLE);
  });

  it('does not follow a redirect and turns a network failure into a fixed sentence', async () => {
    install(() => {
      throw new TypeError('fetch failed: connect ECONNREFUSED 10.0.0.5:443');
    });
    const error = (await client
      .run(FAKE_KEY, ACTOR, 'q', SETTINGS)
      .catch((e: unknown) => e)) as VendorReadError;
    expect(error.failure).toBe(VendorReadFailure.UNREACHABLE);
    expect(error.message).not.toContain('10.0.0.5');
  });
});
