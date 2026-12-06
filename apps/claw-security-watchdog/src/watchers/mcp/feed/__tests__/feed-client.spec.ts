import { describe, expect, it, vi } from 'vitest';

import { McpFeedUnreachableError } from '../../source.js';
import type { McpCursorStore, McpFeedCursors } from '../cursor-store.js';
import { HttpMcpActivitySource } from '../feed-client.js';

const FEED = {
  url: 'http://claw-plugin-service:4021/api/v1/internal/plugins/activity-feed',
  token: 'unit-test-token',
  timeoutMs: 200,
  maxBytes: 2_000,
  pageSize: 2,
  maxPagesPerPoll: 3,
  initialLookbackMs: 600_000,
};

function memoryStore(
  initial: McpFeedCursors | null = null,
): McpCursorStore & { saved: McpFeedCursors[] } {
  const saved: McpFeedCursors[] = [];
  return {
    saved,
    load: () => Promise.resolve(initial),
    save: (cursors) => {
      saved.push(cursors);
      return Promise.resolve();
    },
  };
}

function json(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), { status: 200, ...init });
}

const invocationRow = (id: string): Record<string, unknown> => ({
  id,
  at: '2026-12-06T10:00:00.000Z',
  serverId: 'srv-1',
  serverName: 'Docs',
  urlHost: 'mcp.example.com',
  toolName: 'search',
  riskLevel: 'READ',
  outcome: 'OK',
  errorCode: null,
  durationMs: 5,
  userHash: 'abcdabcdabcdabcd',
});

function build(
  fetchImpl: typeof fetch,
  store = memoryStore(),
  pageSize = FEED.pageSize,
): HttpMcpActivitySource {
  return new HttpMcpActivitySource({
    feed: { ...FEED, pageSize },
    cursorStore: store,
    fetchImpl,
    now: () => Date.parse('2026-12-06T12:00:00.000Z'),
  });
}

describe('HttpMcpActivitySource', () => {
  it('sends the service token, a lookback on the first read, and saves the cursor', async () => {
    const store = memoryStore();
    const fetchImpl = vi.fn().mockResolvedValue(
      json({
        invocations: [invocationRow('i1')],
        servers: [],
        invocationsCursor: 'c1|i1',
        serversCursor: null,
      }),
    );
    const events = await build(fetchImpl as unknown as typeof fetch, store).pull();

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: 'tool-invocation', outcome: 'OK', args: {} });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('since=2026-12-06T11%3A50%3A00.000Z');
    expect((init.headers as Record<string, string>)['Authorization']).toBe(
      'Service unit-test-token',
    );
    expect(init.redirect).toBe('error');
    expect(store.saved.at(-1)).toEqual({ invocations: 'c1|i1', servers: null });
  });

  it('resumes from the stored cursor and drains full pages up to the page cap', async () => {
    const store = memoryStore({ invocations: 'old|x', servers: null });
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        json({
          invocations: [invocationRow('a'), invocationRow('b')],
          servers: [],
          invocationsCursor: 'p1|b',
          serversCursor: null,
        }),
      )
      .mockResolvedValueOnce(
        json({
          invocations: [invocationRow('c')],
          servers: [],
          invocationsCursor: 'p2|c',
          serversCursor: null,
        }),
      );
    const events = await build(fetchImpl as unknown as typeof fetch, store).pull();

    expect(events).toHaveLength(3);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const first = new URL((fetchImpl.mock.calls[0] as [string])[0]);
    expect(first.searchParams.get('invocationsAfter')).toBe('old|x');
    expect(first.searchParams.has('since')).toBe(false);
    expect(
      new URL((fetchImpl.mock.calls[1] as [string])[0]).searchParams.get('invocationsAfter'),
    ).toBe('p1|b');
  });

  it('drops malformed rows but keeps the page', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      json({
        invocations: [invocationRow('ok'), { id: 5 }, 'junk'],
        servers: [],
        invocationsCursor: null,
        serversCursor: null,
      }),
    );
    expect(
      await build(fetchImpl as unknown as typeof fetch, memoryStore(), 10).pull(),
    ).toHaveLength(1);
  });

  it('throws feed-unreachable on a non-2xx answer', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('no', { status: 401 }));
    await expect(build(fetchImpl as unknown as typeof fetch).pull()).rejects.toBeInstanceOf(
      McpFeedUnreachableError,
    );
  });

  it('throws on bad JSON and on the wrong shape', async () => {
    const bad = vi.fn().mockResolvedValue(new Response('<html>', { status: 200 }));
    await expect(build(bad as unknown as typeof fetch).pull()).rejects.toThrow('not JSON');
    const shape = vi.fn().mockResolvedValue(json({ nope: true }));
    await expect(build(shape as unknown as typeof fetch).pull()).rejects.toThrow('wrong shape');
  });

  it('refuses an answer over the byte cap, declared or streamed', async () => {
    const declared = vi
      .fn()
      .mockResolvedValue(
        new Response('{}', { status: 200, headers: { 'content-length': '999999' } }),
      );
    await expect(build(declared as unknown as typeof fetch).pull()).rejects.toThrow('too large');
    const streamed = vi.fn().mockResolvedValue(new Response('x'.repeat(5_000), { status: 200 }));
    await expect(build(streamed as unknown as typeof fetch).pull()).rejects.toThrow('too large');
  });

  it('times out a feed that never answers', async () => {
    const hang = vi.fn().mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(new Error('aborted'));
          });
        }),
    );
    await expect(build(hang as unknown as typeof fetch).pull()).rejects.toThrow('timed out');
  });

  it('never puts the URL or token in the error message', async () => {
    const down = vi
      .fn()
      .mockRejectedValue(new Error(`connect ECONNREFUSED ${FEED.url} ${FEED.token}`));
    const error = await build(down as unknown as typeof fetch)
      .pull()
      .catch((caught: unknown) => caught);
    expect(String(error)).not.toContain('unit-test-token');
    expect(String(error)).not.toContain('claw-plugin-service');
  });
});
