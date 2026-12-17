import { afterEach, vi } from 'vitest';
import type * as SharedUtilities from '@claw/shared-utilities';

import { MappedReadClient } from '../clients/mapped-read.client';
import { PLATFORM_READ_TEMPLATE_SEEDS } from '../templates/platform-read-templates';
import { type VendorReadError, VendorReadFailure } from '../types/vendor-read-error';
import { FAKE_KEY, jsonResponse } from './support/vendor-read.support';

vi.mock('@claw/shared-utilities', async (importOriginal) => {
  const actual = await importOriginal<typeof SharedUtilities>();
  return {
    ...actual,
    pinnedFetch: (input: string | URL, init?: RequestInit): Promise<Response> =>
      globalThis.fetch(input, init),
  };
});

const template = (slug: string): { publicConfig: unknown; baseUrl: string } => {
  const found = PLATFORM_READ_TEMPLATE_SEEDS.find((seed) => seed.slug === slug);
  if (found === undefined) {
    throw new Error(`no template ${slug}`);
  }
  return { publicConfig: found.config.publicConfig, baseUrl: found.baseUrl };
};

const read = (
  slug: string,
  input: string,
  extra?: Record<string, string>,
  timeoutMs = 5_000,
): Promise<unknown> => {
  const { publicConfig, baseUrl } = template(slug);
  return new MappedReadClient().read(
    publicConfig,
    baseUrl,
    FAKE_KEY,
    input,
    20,
    timeoutMs,
    undefined,
    extra,
  );
};

const failureOf = async (promise: Promise<unknown>): Promise<VendorReadError> => {
  try {
    await promise;
  } catch (error) {
    return error as VendorReadError;
  }
  throw new Error('expected a failure');
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MappedReadClient', () => {
  it('sends the words and the count in the query, the key only in the header, and reads the JSON', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ results: [{ id: 1 }] }));
    vi.stubGlobal('fetch', fetchMock);
    const body = await read('serpent-youtube-search', 'a topic');
    expect(body).toEqual({ results: [{ id: 1 }] });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL | string, RequestInit];
    const parsed = new URL(String(url));
    expect(parsed.origin).toBe('https://apiserpent.com');
    expect(parsed.searchParams.get('q')).toBe('a topic');
    expect(parsed.searchParams.get('num')).toBe('20');
    expect(String(url)).not.toContain(FAKE_KEY);
    expect(JSON.stringify(init.headers)).toContain(FAKE_KEY);
    expect(init.redirect).toBe('error');
  });

  it('adds the extra parameters of a link read (a Reddit post: its community)', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ comments: [] }));
    vi.stubGlobal('fetch', fetchMock);
    await read('serpent-reddit-post', '1abcde', { subreddit: 'python' });
    const [url] = fetchMock.mock.calls[0] as unknown as [URL | string];
    const parsed = new URL(String(url));
    expect(parsed.searchParams.get('post_id')).toBe('1abcde');
    expect(parsed.searchParams.get('subreddit')).toBe('python');
  });

  it('refuses a mapping that is not valid, a base address that is not public, and a missing key', async () => {
    const client = new MappedReadClient();
    const { baseUrl } = template('serpent-youtube-search');
    const bad = await failureOf(client.read({ nope: true }, baseUrl, FAKE_KEY, 'q', 5, 1_000));
    expect(bad.failure).toBe(VendorReadFailure.BLOCKED);
    const { publicConfig } = template('serpent-youtube-search');
    const local = await failureOf(
      client.read(publicConfig, 'http://127.0.0.1', FAKE_KEY, 'q', 5, 1_000),
    );
    expect(local.failure).toBe(VendorReadFailure.BLOCKED);
    const keyless = await failureOf(client.read(publicConfig, baseUrl, '', 'q', 5, 1_000));
    expect(keyless.failure).toBe(VendorReadFailure.BLOCKED);
  });

  it.each([
    [402, VendorReadFailure.OUT_OF_CREDIT],
    [429, VendorReadFailure.RATE_LIMITED],
    [503, VendorReadFailure.UNREACHABLE],
    [404, VendorReadFailure.UNREACHABLE],
  ])('turns HTTP %s into a fixed sentence and the right failure', async (status, failure) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status })),
    );
    const error = await failureOf(read('serpent-youtube-search', 'q'));
    expect(error.failure).toBe(failure);
    expect(error.message).toMatch(/HTTP \d{3}/u);
    expect(error.message).not.toContain(FAKE_KEY);
  });

  it('names the kind of refusal a vendor gave, and nothing else of its answer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ success: false, code: 'not_found', message: `gone ${FAKE_KEY}` }),
            {
              status: 404,
            },
          ),
      ),
    );
    const error = await failureOf(read('serpent-substack-posts', 'q'));
    expect(error.message).toBe('Vendor read failed: HTTP 404 (not_found)');
  });

  it('refuses an answer that is not JSON, and a network failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>', { headers: { 'content-type': 'text/html' } })),
    );
    expect((await failureOf(read('serpent-youtube-search', 'q'))).failure).toBe(
      VendorReadFailure.UNREADABLE,
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('connection reset to https://apiserpent.com/?key=abc');
      }),
    );
    const net = await failureOf(read('serpent-youtube-search', 'q'));
    expect(net.failure).toBe(VendorReadFailure.UNREACHABLE);
    expect(net.message).not.toContain('abc');
  });

  it('reports a timeout as TIMED_OUT', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'TimeoutError';
            reject(error);
          });
        });
      }),
    );
    const error = await failureOf(read('serpent-youtube-search', 'q', undefined, 20));
    expect(error.failure).toBe(VendorReadFailure.TIMED_OUT);
  });
});
