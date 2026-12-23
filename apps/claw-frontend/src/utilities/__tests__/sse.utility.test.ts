import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuthStore } from '@/stores/auth.store';
import type { UserProfile } from '@/types';
import { connectSse } from '@/utilities/sse.utility';

function signIn(accessToken: string): void {
  useAuthStore
    .getState()
    .setAuth({ accessToken, user: { id: 'u1' } as UserProfile, persistent: true });
}

function createMockStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller): void {
      if (index < chunks.length) {
        controller.enqueue(encoder.encode(chunks[index]));
        index++;
      } else {
        controller.close();
      }
    },
  });
}

describe('sse.utility', () => {
  beforeEach(() => {
    useAuthStore.getState().clearAuth();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends Authorization header with the token held in memory', async () => {
    signIn('test-jwt-token');

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(createMockStream([]), { status: 200 }));

    const connection = connectSse('http://localhost/stream', {
      onMessage: vi.fn(),
      onError: vi.fn(),
    });

    // Wait for fetch to be called
    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledOnce();
    });

    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer test-jwt-token');
    expect(headers['Accept']).toBe('text/event-stream');

    connection.close();
  });

  it('sends the language of the page, so the stream follows the app language', async () => {
    window.history.pushState({}, '', '/fr/chat/t1');
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(createMockStream([]), { status: 200 }));

    const connection = connectSse('http://localhost/stream', {
      onMessage: vi.fn(),
      onError: vi.fn(),
    });
    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledOnce();
    });

    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)['Accept-Language']).toBe('fr');

    connection.close();
    window.history.pushState({}, '', '/');
  });

  it('gets the token back after a reload before opening the stream', async () => {
    signIn('lost-with-the-page');
    useAuthStore.setState({ accessToken: null });
    vi.spyOn(axios, 'post').mockResolvedValue({ data: { tokens: { accessToken: 'restored' } } });
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(createMockStream([]), { status: 200 }));

    const connection = connectSse(
      'http://localhost/stream',
      { onMessage: vi.fn(), onError: vi.fn() },
      { reconnect: false },
    );
    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledOnce();
    });

    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer restored');
    connection.close();
  });

  it('refreshes an expired token on 401 and reconnects without reporting an error', async () => {
    signIn('expired');
    const post = vi
      .spyOn(axios, 'post')
      .mockResolvedValue({ data: { tokens: { accessToken: 'renewed' } } });
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValue(new Response(createMockStream([]), { status: 200 }));
    const onError = vi.fn();

    const connection = connectSse('http://localhost/stream', { onMessage: vi.fn(), onError });
    await vi.waitFor(
      () => {
        expect(fetchSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
      },
      { timeout: 5000 },
    );

    const [, init] = fetchSpy.mock.calls[1] as [string, RequestInit];
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer renewed');
    expect(post).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    connection.close();
  });

  it('does not include Authorization header when no token exists', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(createMockStream([]), { status: 200 }));

    const connection = connectSse('http://localhost/stream', {
      onMessage: vi.fn(),
      onError: vi.fn(),
    });

    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledOnce();
    });

    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers['Authorization']).toBeUndefined();

    connection.close();
  });

  it('parses SSE data lines and calls onMessage', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        createMockStream([
          'data: {"type":"done"}\n\n',
          'data: {"type":"error","error":"fail"}\n\n',
        ]),
        { status: 200 },
      ),
    );

    const onMessage = vi.fn();
    const connection = connectSse('http://localhost/stream', {
      onMessage,
      onError: vi.fn(),
    });

    await vi.waitFor(() => {
      expect(onMessage).toHaveBeenCalledTimes(2);
    });

    expect(onMessage).toHaveBeenCalledWith('{"type":"done"}');
    expect(onMessage).toHaveBeenCalledWith('{"type":"error","error":"fail"}');

    connection.close();
  });

  it('calls onError when fetch returns non-ok status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 401 }));

    const onError = vi.fn();
    const connection = connectSse('http://localhost/stream', {
      onMessage: vi.fn(),
      onError,
    });

    await vi.waitFor(() => {
      expect(onError).toHaveBeenCalledOnce();
    });

    const error = onError.mock.calls[0]?.[0] as Error;
    expect(error.message).toContain('401');

    connection.close();
  });

  it('close() aborts the connection without calling onError', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );

    const onError = vi.fn();
    const connection = connectSse('http://localhost/stream', {
      onMessage: vi.fn(),
      onError,
    });

    connection.close();

    // Give time for async error handling
    await new Promise((r) => {
      setTimeout(r, 50);
    });

    expect(onError).not.toHaveBeenCalled();
  });

  it('auto-reconnects after a transport error when reconnect=true', async () => {
    let attempts = 0;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      attempts++;
      if (attempts < 2) {
        return new Response(null, { status: 502 });
      }
      return new Response(createMockStream(['data: {"ok":true}\n\n']), { status: 200 });
    });

    const onMessage = vi.fn();
    const onReconnect = vi.fn();
    const connection = connectSse(
      'http://localhost/stream',
      { onMessage, onError: vi.fn(), onReconnect },
      { reconnect: true },
    );

    await vi.waitFor(
      () => {
        expect(onMessage).toHaveBeenCalled();
        expect(onReconnect).toHaveBeenCalled();
      },
      { timeout: 5000 },
    );

    expect(fetchSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    connection.close();
  });

  it('does not reconnect when reconnect=false', async () => {
    let attempts = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      attempts++;
      return new Response(null, { status: 502 });
    });

    const onError = vi.fn();
    const connection = connectSse(
      'http://localhost/stream',
      { onMessage: vi.fn(), onError },
      { reconnect: false },
    );

    await vi.waitFor(() => {
      expect(onError).toHaveBeenCalled();
    });

    // Give time for any unexpected reconnect attempts.
    await new Promise((r) => {
      setTimeout(r, 200);
    });

    expect(attempts).toBe(1);
    connection.close();
  });

  it('handles chunked SSE data split across multiple reads', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(createMockStream(['data: {"type', '":"done"}\n\n']), { status: 200 }),
    );

    const onMessage = vi.fn();
    const connection = connectSse('http://localhost/stream', {
      onMessage,
      onError: vi.fn(),
    });

    await vi.waitFor(() => {
      expect(onMessage).toHaveBeenCalledOnce();
    });

    expect(onMessage).toHaveBeenCalledWith('{"type":"done"}');

    connection.close();
  });
  describe('reconnect options', () => {
    afterEach(() => vi.useRealTimers());

    it('gives up after maxAttempts reconnects and reports exhaustion', async () => {
      vi.useFakeTimers();
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
      const onError = vi.fn();
      const connection = connectSse(
        'http://localhost/stream',
        { onMessage: vi.fn(), onError },
        { maxAttempts: 2 },
      );
      await vi.advanceTimersByTimeAsync(60_000);
      expect(fetchSpy).toHaveBeenCalledTimes(3);
      expect(onError).toHaveBeenLastCalledWith(
        expect.objectContaining({ message: 'SSE reconnect attempts exhausted' }),
      );
      connection.close();
    });

    it('adds up to the jitter ratio to each back-off delay', async () => {
      vi.useFakeTimers();
      vi.spyOn(Math, 'random').mockReturnValue(1);
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
      const connection = connectSse(
        'http://localhost/stream',
        { onMessage: vi.fn(), onError: vi.fn() },
        { maxAttempts: 3, jitterRatio: 0.5 },
      );
      await vi.advanceTimersByTimeAsync(1400);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(200);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      connection.close();
    });

    it('starts the back-off over after a connection that was live', async () => {
      vi.useFakeTimers();
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(() =>
          Promise.resolve(new Response(createMockStream(['data: {"a":1}\n\n']), { status: 200 })),
        );
      const connection = connectSse(
        'http://localhost/stream',
        { onMessage: vi.fn(), onError: vi.fn() },
        { maxAttempts: 1, resetAttemptsAfterLive: true },
      );
      // Every connection is live and then closed cleanly: without the reset it would stop after one.
      await vi.advanceTimersByTimeAsync(10_000);
      expect(fetchSpy.mock.calls.length).toBeGreaterThan(3);
      connection.close();
    });
  });
});
