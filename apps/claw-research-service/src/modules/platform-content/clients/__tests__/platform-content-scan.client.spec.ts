import { afterEach, describe, expect, it, vi } from 'vitest';

import { PlatformContentScanClient } from '../platform-content-scan.client';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      FILE_SERVICE_URL: 'https://file-service:4006',
      INTER_SERVICE_AUTH_TOKEN: 't'.repeat(32),
    }),
  },
}));

const request = () => ({
  bytes: Buffer.from('{"a":1}'),
  filename: 'platform-content.json',
  mimeType: 'application/json',
  signal: new AbortController().signal,
});

describe('PlatformContentScanClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the bytes to the internal scan route with the service token and no redirects', async () => {
    const send = vi.fn(async () => new Response(JSON.stringify({ clean: true }), { status: 200 }));
    vi.stubGlobal('fetch', send);
    expect(await new PlatformContentScanClient().scan(request())).toEqual({ clean: true });
    const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://file-service:4006/api/v1/internal/files/scan');
    expect(init.redirect).toBe('error');
    expect(init.headers).toMatchObject({ Authorization: `Service ${'t'.repeat(32)}` });
    expect(JSON.parse(init.body as string)).toMatchObject({
      contentBase64: Buffer.from('{"a":1}').toString('base64'),
    });
  });

  it.each([
    ['a 422 refusal', () => new Response('{}', { status: 422 })],
    ['scanner down (503)', () => new Response('{}', { status: 503 })],
    ['an odd 200 answer', () => new Response(JSON.stringify({ clean: 'yes' }), { status: 200 })],
    ['an unreadable 200 body', () => new Response('nope', { status: 200 })],
  ])('refuses on %s', async (_name, answer) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => answer()),
    );
    expect((await new PlatformContentScanClient().scan(request())).clean).toBe(false);
  });

  it('refuses when the call throws or times out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
    );
    expect((await new PlatformContentScanClient().scan(request())).clean).toBe(false);
  });
});
