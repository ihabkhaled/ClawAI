import axios from 'axios';
import type { AxiosInstance, AxiosError, InternalAxiosRequestConfig } from 'axios';

import { API_BASE_URL } from '@/constants';
import { answerPasswordChangeRefusal } from '@/lib/password-change-gate';
import { bearerTokenOf, ensureAccessToken, refreshSession } from '@/lib/session-refresh';
import { useComposerEffortStore } from '@/stores/composer-effort.store';
import { clearAuthStorage, getAccessToken, isAuthRefreshExemptPath } from '@/utilities';
import { readActiveAppLocale } from '@/utilities/app-language.utility';
import { effortHeaderFor } from '@/utilities/composer-effort.utility';
import { isPasswordChangeRefusal } from '@/utilities/password-change.utility';
import { redirectToLoginUnlessPublicPage } from '@/utilities/redirect-to-login.utility';

function createHttpClient(): AxiosInstance {
  const client = axios.create({
    baseURL: API_BASE_URL,
    timeout: 30000,
    headers: { 'Content-Type': 'application/json' },
  });

  client.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
    // Just after a reload there is no token in memory yet; the refresh cookie supplies it first.
    const token = isAuthRefreshExemptPath(config.url ?? '')
      ? getAccessToken()
      : await ensureAccessToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    // Add correlation ID for request tracing across services
    config.headers['X-Request-ID'] = crypto.randomUUID();
    // The language the page is shown in, so every line the server words for the reader (the chat
    // harness panel included) follows the app language. The standard header is CORS-safelisted.
    const appLocale = readActiveAppLocale();
    if (appLocale !== null) {
      config.headers['Accept-Language'] = appLocale;
    }
    // The picked effort, on chat requests only and only once picked: without it the server uses the lowest.
    Object.assign(
      config.headers,
      effortHeaderFor(config.url ?? '', useComposerEffortStore.getState().effort),
    );
    return config;
  });

  client.interceptors.response.use(
    (response) => response,
    async (error: AxiosError) => {
      const originalRequest = error.config as InternalAxiosRequestConfig & {
        _retry?: boolean;
        _passwordRetry?: boolean;
      };

      // "Change your password first" (ADR-265) is not a sign-out: the gate marks the account, or
      // answers with a fresh token when the one sent is older than the change. One retry.
      if (await isPasswordChangeRefusal(error.response?.status, error.response?.data)) {
        if (originalRequest._passwordRetry) {
          return Promise.reject(error);
        }
        originalRequest._passwordRetry = true;
        const retryToken = await answerPasswordChangeRefusal(
          bearerTokenOf(originalRequest.headers.Authorization),
        );
        if (retryToken === null) {
          return Promise.reject(error);
        }
        originalRequest.headers.Authorization = `Bearer ${retryToken}`;
        return client(originalRequest);
      }

      // Only attempt refresh on 401 and not already retried
      if (error.response?.status !== 401 || originalRequest._retry) {
        return Promise.reject(error);
      }

      // Some requests must never be able to sign the user out. The auth
      // endpoints themselves (a failed login retried through a refresh is a
      // loop) and telemetry (best-effort background traffic the user did not
      // ask for, which must not hold the authority to clear storage and
      // redirect).
      const url = originalRequest.url ?? '';
      if (isAuthRefreshExemptPath(url)) {
        return Promise.reject(error);
      }

      originalRequest._retry = true;
      // A refresh that could not even be attempted (offline, 5xx) rejects
      // here with its own error: the request fails, the session stays.
      const refreshedAccess = await refreshSession(
        bearerTokenOf(originalRequest.headers.Authorization),
      );
      if (refreshedAccess === null) {
        clearAuthStorage();
        redirectToLoginUnlessPublicPage();
        return Promise.reject(error);
      }
      originalRequest.headers.Authorization = `Bearer ${refreshedAccess}`;
      return client(originalRequest);
    },
  );

  return client;
}

export const httpClient = createHttpClient();
