import axios, { AxiosError, AxiosHeaders } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { API_BASE_URL, AUTH_REFRESH_LOCK } from '@/constants';
import { bearerTokenOf, ensureAccessToken, refreshSession } from '@/lib/session-refresh';
import { useAuthStore } from '@/stores/auth.store';
import type { UserProfile } from '@/types';

const KEY = 'claw-auth-storage';
const user = { id: 'user-1', username: 'claw-admin', mustChangePassword: false } as UserProfile;

function signIn(accessToken: string): void {
  useAuthStore.getState().setAuth({ accessToken, user, persistent: true });
}

/** After a page load: the account is remembered, the token is not. */
function reloaded(): void {
  signIn('gone-with-the-page');
  useAuthStore.setState({ accessToken: null });
}

/** What another tab writes when it signs in again. */
function otherTabSignsIn(signedInAt: number): void {
  localStorage.setItem(
    KEY,
    JSON.stringify({
      state: { user, isAuthenticated: true, persistent: true, signedInAt },
      version: 0,
    }),
  );
}

function refreshed(accessToken: string): { data: unknown } {
  return { data: { tokens: { accessToken } } };
}

function httpError(status: number, data: unknown = {}): AxiosError {
  const headers = new AxiosHeaders();
  return new AxiosError('failed', String(status), { headers }, null, {
    status,
    statusText: '',
    headers,
    config: { headers },
    data,
  });
}

describe('refreshSession', () => {
  let post: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    signIn('stale-access');
    post = vi.spyOn(axios, 'post');
  });

  afterEach(() => {
    post.mockRestore();
    vi.unstubAllGlobals();
    useAuthStore.getState().clearAuth();
  });

  it('asks the cookie route, as the web app, and sends no token of its own', async () => {
    post.mockResolvedValue(refreshed('fresh-access'));

    await refreshSession('stale-access');

    expect(post).toHaveBeenCalledWith(
      `${API_BASE_URL}/auth/web-session/refresh`,
      undefined,
      expect.objectContaining({
        headers: { 'X-Claw-Web-Session': '1' },
        withCredentials: true,
        timeout: expect.any(Number),
      }),
    );
  });

  it('refreshes once for every 401 that arrives together', async () => {
    post.mockResolvedValue(refreshed('fresh-access'));

    const results = await Promise.all([
      refreshSession('stale-access'),
      refreshSession('stale-access'),
      refreshSession('stale-access'),
    ]);

    expect(post).toHaveBeenCalledTimes(1);
    expect(results).toEqual(['fresh-access', 'fresh-access', 'fresh-access']);
    expect(useAuthStore.getState().accessToken).toBe('fresh-access');
    expect(localStorage.getItem(KEY)).not.toContain('fresh-access');
  });

  it('gets a token back after a reload', async () => {
    reloaded();
    post.mockResolvedValue(refreshed('restored-access'));

    await expect(refreshSession(null)).resolves.toBe('restored-access');
    expect(useAuthStore.getState().accessToken).toBe('restored-access');
  });

  it('uses a newer token this tab already has instead of refreshing', async () => {
    await expect(refreshSession('an-older-token')).resolves.toBe('stale-access');
    expect(post).not.toHaveBeenCalled();
  });

  it('refreshes one tab at a time through the Web Locks API', async () => {
    const request = vi.fn((_name: string, task: () => Promise<unknown>) => task());
    vi.stubGlobal('navigator', { ...navigator, locks: { request } });
    post.mockResolvedValue(refreshed('fresh-access'));

    await refreshSession('stale-access');

    expect(request).toHaveBeenCalledWith(AUTH_REFRESH_LOCK, expect.any(Function));
  });

  it.each([401, 400, 403])(
    'ends the session when the refresh is refused with %i',
    async (status) => {
      post.mockRejectedValue(httpError(status));

      await expect(refreshSession('stale-access')).resolves.toBeNull();
      expect(post).toHaveBeenCalledTimes(1);
    },
  );

  // Offline after sleep, a 5xx, a timeout: none of them say the session is over.
  it.each([
    ['offline', new AxiosError('Network Error', 'ERR_NETWORK')],
    ['a 502', httpError(502)],
    ['rate limited', httpError(429)],
  ])('keeps the session when the refresh fails because %s', async (_label, failure) => {
    post.mockRejectedValue(failure);

    await expect(refreshSession('stale-access')).rejects.toBe(failure);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });

  // The user signed in again in another tab while this refresh was failing.
  it('tries again with the cookie of a login another tab made while this one was refused', async () => {
    post.mockImplementationOnce(() => {
      otherTabSignsIn(99);
      return Promise.reject(httpError(401));
    });
    post.mockResolvedValueOnce(refreshed('new-login-access'));

    await expect(refreshSession('stale-access')).resolves.toBe('new-login-access');
    expect(post).toHaveBeenCalledTimes(2);
    expect(useAuthStore.getState().signedInAt).toBe(99);
  });

  it('tries again only once', async () => {
    let signedInAt = 100;
    post.mockImplementation(() => {
      signedInAt += 1;
      otherTabSignsIn(signedInAt);
      return Promise.reject(httpError(401));
    });

    await expect(refreshSession('stale-access')).resolves.toBeNull();
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('does not revive a session another tab signed out while the refresh was in flight', async () => {
    post.mockImplementation(() => {
      localStorage.removeItem(KEY);
      return Promise.resolve(refreshed('too-late'));
    });

    await expect(refreshSession('stale-access')).resolves.toBeNull();
    expect(useAuthStore.getState().accessToken).not.toBe('too-late');
  });

  it('keeps a ban notice for the sign-in page when the refresh is answered ACCOUNT_BANNED', async () => {
    sessionStorage.clear();
    post.mockRejectedValue(
      httpError(403, { code: 'ACCOUNT_BANNED', banPermanent: true, bannedUntil: null }),
    );

    await expect(refreshSession('stale-access')).resolves.toBeNull();
    expect(JSON.parse(sessionStorage.getItem('claw.ban-notice') ?? 'null')).toEqual({
      permanent: true,
      until: null,
    });
  });

  it('stores no notice when the refresh is refused for any other reason', async () => {
    sessionStorage.clear();
    post.mockRejectedValue(httpError(401));
    await expect(refreshSession('stale-access')).resolves.toBeNull();
    expect(sessionStorage.getItem('claw.ban-notice')).toBeNull();
  });

  it('does not call the server when nobody is signed in', async () => {
    useAuthStore.getState().clearAuth();

    await expect(refreshSession(null)).resolves.toBeNull();
    expect(post).not.toHaveBeenCalled();
  });
});

describe('ensureAccessToken', () => {
  let post: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    post = vi.spyOn(axios, 'post');
  });

  afterEach(() => {
    post.mockRestore();
    useAuthStore.getState().clearAuth();
  });

  it('returns the token in memory without a call', async () => {
    signIn('have-one');

    await expect(ensureAccessToken()).resolves.toBe('have-one');
    expect(post).not.toHaveBeenCalled();
  });

  it('restores it after a reload', async () => {
    reloaded();
    post.mockResolvedValue(refreshed('restored'));

    await expect(ensureAccessToken()).resolves.toBe('restored');
  });

  it('answers null, without a call, for a visitor who is not signed in', async () => {
    await expect(ensureAccessToken()).resolves.toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('answers null and keeps the session when the server cannot be reached', async () => {
    reloaded();
    post.mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK'));

    await expect(ensureAccessToken()).resolves.toBeNull();
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });
});

describe('bearerTokenOf', () => {
  it.each([
    ['Bearer abc.def', 'abc.def'],
    ['Basic abc', null],
    [undefined, null],
    [42, null],
  ])('%j → %j', (header, expected) => {
    expect(bearerTokenOf(header)).toBe(expected);
  });
});
