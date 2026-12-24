import { HttpMethod } from '@claw/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { httpRequest } from '../fetch-client.utility';

const URL = 'http://auth-service:4001/api/v1/internal/quota/unbilled-thinking';
// Declared, so the test does not depend on which service addresses the machine has in its environment.
const allowedHosts = new Set(['auth-service:4001']);

function answer(response: Response): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => response),
  );
}

const call = () =>
  httpRequest<unknown>({ url: URL, method: HttpMethod.POST, body: {}, allowedHosts });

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

  it('still fails on a body that is not JSON', async () => {
    answer(new Response('<html>bad gateway</html>', { status: 502 }));

    await expect(call()).rejects.toThrow(SyntaxError);
  });
});
