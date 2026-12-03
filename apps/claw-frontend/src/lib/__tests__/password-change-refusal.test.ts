import axios, { AxiosError } from 'axios';
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AUTH_STORAGE_KEY } from '@/constants/auth.constants';
import { httpClient } from '@/lib/http-client';
import { apiClient } from '@/services/shared/api-client';
import { useAuthStore } from '@/stores/auth.store';
import type { UserProfile } from '@/types';

/**
 * The server refuses an account that must change its password with 403 PASSWORD_CHANGE_REQUIRED
 * (ADR-265). It is never a sign-out and never an English sentence on screen: the account is marked,
 * or, when the token is older than the change, refreshed once.
 */
const SERVER_SENTENCE = 'You must change your password before using the application';
let issued = 0;

function sessionWith(accessToken: string, mustChangePassword: boolean): void {
  useAuthStore.getState().setAuth({
    accessToken,
    refreshToken: 'refresh-token',
    user: { id: 'u1', mustChangePassword } as unknown as UserProfile,
    persistent: true,
  });
}

function refusing(isRefused: (token: string) => boolean): {
  adapter: AxiosAdapter;
  sent: string[];
} {
  const sent: string[] = [];
  const adapter: AxiosAdapter = (config: InternalAxiosRequestConfig) => {
    const token = String(config.headers.Authorization).replace('Bearer ', '');
    sent.push(token);
    if (!isRefused(token)) {
      return Promise.resolve({
        data: { ok: true },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      });
    }
    const response = {
      data: {
        statusCode: 403,
        message: SERVER_SENTENCE,
        code: 'PASSWORD_CHANGE_REQUIRED',
        errorCode: 'PASSWORD_CHANGE_REQUIRED',
      },
      status: 403,
      statusText: 'Forbidden',
      headers: {},
      config,
    };
    return Promise.reject(new AxiosError('refused', 'ERR_BAD_REQUEST', config, null, response));
  };
  return { adapter, sent };
}

describe('a PASSWORD_CHANGE_REQUIRED refusal', () => {
  const originalAdapter = httpClient.defaults.adapter;
  const refresh = vi.spyOn(axios, 'post');
  const me = vi.spyOn(axios, 'get');

  beforeEach(() => {
    localStorage.clear();
    refresh.mockReset().mockImplementation(() => {
      issued += 1;
      return Promise.resolve({
        data: { tokens: { accessToken: `fresh-${String(issued)}`, refreshToken: 'refresh-token' } },
      });
    });
    me.mockReset();
  });

  afterEach(() => {
    httpClient.defaults.adapter = originalAdapter;
  });

  it('marks a flagged account, keeps the session and prints nothing', async () => {
    sessionWith('token-a', false);
    me.mockResolvedValue({ data: { id: 'u1', mustChangePassword: true } });
    const server = refusing(() => true);
    httpClient.defaults.adapter = server.adapter;

    await expect(apiClient.get('/chat-threads')).rejects.toMatchObject({
      status: 403,
      code: 'PASSWORD_CHANGE_REQUIRED',
      message: '',
    });

    expect(useAuthStore.getState().user?.mustChangePassword).toBe(true);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).not.toBeNull();
    expect(refresh).not.toHaveBeenCalled();
    expect(server.sent).toEqual(['token-a']);

    // Already marked: a later refusal asks nobody.
    await expect(apiClient.get('/notifications')).rejects.toMatchObject({ status: 403 });
    expect(me).toHaveBeenCalledTimes(1);
  });

  it('refreshes once and sends again when the account is no longer flagged', async () => {
    sessionWith('token-b', false);
    me.mockResolvedValue({ data: { id: 'u1', mustChangePassword: false } });
    const server = refusing((token) => token === 'token-b');
    httpClient.defaults.adapter = server.adapter;

    await expect(apiClient.get('/chat-threads')).resolves.toMatchObject({ status: 200 });

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(server.sent).toEqual(['token-b', `fresh-${String(issued)}`]);
    expect(useAuthStore.getState().user?.mustChangePassword).toBe(false);
  });

  it('does not loop when the fresh token is refused too', async () => {
    sessionWith('token-c', false);
    me.mockResolvedValue({ data: { id: 'u1', mustChangePassword: false } });
    const server = refusing(() => true);
    httpClient.defaults.adapter = server.adapter;

    await expect(apiClient.get('/a')).rejects.toMatchObject({ status: 403 });
    await expect(apiClient.get('/b')).rejects.toMatchObject({ status: 403 });

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(server.sent).toHaveLength(3);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });
});
