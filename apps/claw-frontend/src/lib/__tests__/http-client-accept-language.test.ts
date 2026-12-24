import { AxiosHeaders } from 'axios';
import type { InternalAxiosRequestConfig } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { httpClient } from '@/lib/http-client';

vi.mock('@/lib/session-refresh', () => ({
  bearerTokenOf: () => null,
  refreshSession: vi.fn(),
  ensureAccessToken: () => Promise.resolve('token'),
}));

type RequestHandler = (config: InternalAxiosRequestConfig) => Promise<InternalAxiosRequestConfig>;

/** The request interceptor itself: what every API call of the page passes through before it leaves. */
async function sendThroughClient(url: string): Promise<InternalAxiosRequestConfig> {
  const handlers = (
    httpClient.interceptors.request as unknown as {
      handlers: Array<{ fulfilled?: RequestHandler }>;
    }
  ).handlers;
  const onRequest = handlers.find((handler) => handler.fulfilled !== undefined)?.fulfilled;
  if (onRequest === undefined) {
    throw new Error('no request interceptor registered');
  }
  return onRequest({ url, headers: new AxiosHeaders() } as InternalAxiosRequestConfig);
}

describe('the shared HTTP client sends the app language', () => {
  afterEach(() => {
    window.history.pushState({}, '', '/');
    document.documentElement.lang = '';
  });

  it('puts the language of the page in Accept-Language on every request', async () => {
    window.history.pushState({}, '', '/ar/chat/t1');
    const config = await sendThroughClient('/chat-messages/send');
    expect(config.headers.get('Accept-Language')).toBe('ar');
  });

  it('is right at once after a language switch, with no reload', async () => {
    window.history.pushState({}, '', '/en/chat/t1');
    expect((await sendThroughClient('/chat-messages/send')).headers.get('Accept-Language')).toBe(
      'en',
    );

    window.history.pushState({}, '', '/zh/chat/t1');
    expect((await sendThroughClient('/chat-messages/send')).headers.get('Accept-Language')).toBe(
      'zh',
    );
  });

  it('sends the bare tag, not zh-Hans', async () => {
    window.history.pushState({}, '', '/chat/t1');
    document.documentElement.lang = 'zh-Hans';
    const config = await sendThroughClient('/chat-messages/send');
    expect(config.headers.get('Accept-Language')).toBe('zh');
  });

  it('sends none when the page names no supported language, rather than a wrong one', async () => {
    window.history.pushState({}, '', '/chat/t1');
    document.documentElement.lang = '';
    const config = await sendThroughClient('/chat-messages/send');
    expect(config.headers.has('Accept-Language')).toBe(false);
  });
});
