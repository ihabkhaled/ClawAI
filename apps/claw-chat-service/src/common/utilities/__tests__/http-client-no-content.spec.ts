import { afterEach, vi } from 'vitest';

import { httpRequest } from '../http-client.utility';

const URL = 'http://auth-service:4001/api/v1/internal/quota/unbilled-thinking';

function answer(response: Response): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => response),
  );
}

const call = () => httpRequest<unknown>({ url: URL, method: 'POST', body: {} });

describe('httpRequest and answers with no body', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([204, 205])('reads a %i as a success with no data', async (status) => {
    answer(new Response(null, { status }));

    await expect(call()).resolves.toEqual({ status, ok: true, data: undefined });
  });

  it.each([200, 502])('still fails on a %i with an empty body', async (status) => {
    answer(new Response('', { status }));

    await expect(call()).rejects.toThrow(SyntaxError);
  });
});
