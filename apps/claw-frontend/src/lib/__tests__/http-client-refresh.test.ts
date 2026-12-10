import type { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { httpClient } from '@/lib/http-client';
import type * as UtilitiesModule from '@/utilities';

const { clearAuthStorageMock, refreshSessionMock, ensureAccessTokenMock } = vi.hoisted(() => ({
  clearAuthStorageMock: vi.fn(),
  refreshSessionMock: vi.fn<(stale: string | null) => Promise<string | null>>(),
  ensureAccessTokenMock: vi.fn<() => Promise<string | null>>(),
}));

vi.mock('@/utilities', async (importOriginal) => {
  const actual = await importOriginal<typeof UtilitiesModule>();
  return {
    ...actual,
    getAccessToken: () => 'expired-token',
    clearAuthStorage: clearAuthStorageMock,
  };
});

vi.mock('@/lib/session-refresh', () => ({
  bearerTokenOf: () => 'expired-token',
  refreshSession: refreshSessionMock,
  ensureAccessToken: ensureAccessTokenMock,
}));

/**
 * The interceptor itself, not the list it consults.
 *
 * A test that re-derives the exemption from the constant proves the constant's
 * contents and nothing else — it stays green if the interceptor stops reading
 * it. This drives the response interceptor that actually decides whether a 401
 * ends the session.
 */
function unauthorized(url: string): AxiosError {
  return {
    // Sent with the token storage still holds, so it really is the stale one.
    config: {
      url,
      headers: { Authorization: 'Bearer expired-token' },
    } as InternalAxiosRequestConfig,
    response: { status: 401 },
    isAxiosError: true,
  } as AxiosError;
}

async function handle401(url: string): Promise<void> {
  const handlers = (
    httpClient.interceptors.response as unknown as {
      handlers: Array<{ rejected?: (error: AxiosError) => Promise<unknown> }>;
    }
  ).handlers;
  const onRejected = handlers.find((handler) => handler.rejected !== undefined)?.rejected;
  if (onRejected === undefined) {
    throw new Error('no response interceptor registered');
  }
  await onRejected(unauthorized(url)).catch(() => undefined);
}

describe('http client 401 handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // The refresh is refused, so entering the flow clears storage and redirects —
    // which makes "did it enter the flow?" observable.
    refreshSessionMock.mockResolvedValue(null);
  });

  it('does not end the session when a telemetry batch write 401s', async () => {
    await handle401('/client-logs/batch');

    expect(clearAuthStorageMock).not.toHaveBeenCalled();
  });

  it('does end the session when a real application request 401s', async () => {
    await handle401('/chat-messages/thread/abc');

    expect(clearAuthStorageMock).toHaveBeenCalled();
  });

  it.each(['/auth/web-session/logout', '/auth/web-session/refresh', '/auth/login'])(
    'never refreshes for %s',
    async (url) => {
      await handle401(url);

      expect(refreshSessionMock).not.toHaveBeenCalled();
      expect(clearAuthStorageMock).not.toHaveBeenCalled();
    },
  );

  it('still refreshes for the admin log-reading routes', async () => {
    // They share the telemetry prefix but are authenticated admin reads.
    await handle401('/client-logs/stats');

    expect(clearAuthStorageMock).toHaveBeenCalled();
  });

  describe('on a public page', () => {
    const originalLocation = window.location;
    const hrefSetter = vi.fn();

    beforeEach(() => {
      hrefSetter.mockClear();
    });

    function stubLocation(pathname: string): void {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: {
          pathname,
          get href(): string {
            return pathname;
          },
          set href(value: string) {
            hrefSetter(value);
          },
        },
      });
    }

    afterEach(() => {
      Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
    });

    it.each(['/en/threads/board', '/de/threads/board', '/en/threads/clear-writing'])(
      'drops a dead session quietly and never redirects (%s)',
      async (pathname) => {
        stubLocation(pathname);
        await handle401('/thread-publications/public/clear-writing/reader-view');

        expect(clearAuthStorageMock).toHaveBeenCalled();
        expect(hrefSetter).not.toHaveBeenCalled();
      },
    );

    it('still redirects from a page that needs login', async () => {
      stubLocation('/ar/settings');
      await handle401('/users/me');

      // The sign-in screen in the language of the page the session died on.
      expect(hrefSetter).toHaveBeenCalledWith('/ar/login');
    });
  });
});

describe('http client request token', () => {
  type RequestHandler = (config: InternalAxiosRequestConfig) => Promise<InternalAxiosRequestConfig>;

  async function prepare(url: string): Promise<InternalAxiosRequestConfig> {
    const handlers = (
      httpClient.interceptors.request as unknown as {
        handlers: Array<{ fulfilled: RequestHandler }>;
      }
    ).handlers;
    const onRequest = handlers[0]?.fulfilled;
    if (onRequest === undefined) {
      throw new Error('no request interceptor registered');
    }
    return onRequest({ url, headers: {} } as unknown as InternalAxiosRequestConfig);
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('waits for the token to be restored before sending a request', async () => {
    ensureAccessTokenMock.mockResolvedValue('restored');

    const config = await prepare('/chat-threads');

    expect(config.headers.Authorization).toBe('Bearer restored');
  });

  it('sends a visitor request without a token', async () => {
    ensureAccessTokenMock.mockResolvedValue(null);

    const config = await prepare('/plans');

    expect(config.headers.Authorization).toBeUndefined();
  });

  // The sign-in and sign-out calls hold the session lock a restore would wait for.
  it.each(['/auth/login', '/auth/web-session/logout'])(
    'never restores first for %s',
    async (url) => {
      await prepare(url);

      expect(ensureAccessTokenMock).not.toHaveBeenCalled();
    },
  );
});
