import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError } from '../http-error';
import { lookupSessionState } from '../session-state-lookup';

const fetchMock = vi.fn();

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('lookupSessionState', () => {
  beforeEach(() => {
    process.env['AUTH_SERVICE_URL'] = 'http://auth-service:4001/';
    process.env['INTER_SERVICE_AUTH_TOKEN'] = 'service-token';
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env['AUTH_SERVICE_URL'];
    delete process.env['INTER_SERVICE_AUTH_TOKEN'];
  });

  it('calls the internal session-state endpoint with the service token', async () => {
    fetchMock.mockResolvedValue(answer(200, { revoked: true, passwordChangeSatisfied: false }));

    const state = await lookupSessionState('sess/1');

    expect(state).toEqual({ revoked: true, passwordChangeSatisfied: false });
    const [url, init] = fetchMock.mock.calls[0] as [string | URL, RequestInit];
    expect(String(url)).toBe('http://auth-service:4001/api/v1/internal/sessions/sess%2F1/state');
    expect(init.headers).toEqual({ Authorization: 'Service service-token' });
    expect(init.redirect).toBe('error');
  });

  it.each([
    ['an error status', () => answer(500, {})],
    ['an unauthorised answer', () => answer(401, {})],
    ['a malformed body', () => answer(200, { revoked: 'no' })],
    ['a non-JSON body', () => new Response('nope', { status: 200 })],
  ])('refuses (503) on %s', async (_label, respond) => {
    fetchMock.mockResolvedValue(respond());
    await expect(lookupSessionState('s')).rejects.toMatchObject({
      statusCode: 503,
      errorCode: 'SESSION_CHECK_UNAVAILABLE',
    });
  });

  it('refuses (503) when auth-service cannot be reached', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(lookupSessionState('s')).rejects.toBeInstanceOf(HttpError);
  });

  it('refuses (503) when the URL or the token is not configured', async () => {
    delete process.env['INTER_SERVICE_AUTH_TOKEN'];
    await expect(lookupSessionState('s')).rejects.toMatchObject({ statusCode: 503 });
    process.env['INTER_SERVICE_AUTH_TOKEN'] = 'service-token';
    delete process.env['AUTH_SERVICE_URL'];
    await expect(lookupSessionState('s')).rejects.toMatchObject({ statusCode: 503 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
