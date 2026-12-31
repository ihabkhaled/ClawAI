import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fetchLogWindow } from '../server-logs-window.client';

const QUERY = {
  from: new Date('2026-12-29T09:59:00.000Z'),
  to: new Date('2026-12-29T10:01:00.000Z'),
  services: ['nginx', 'auth-service'],
};
const TARGET = { url: 'https://server-logs-service:4011', token: 'test-token', timeoutMs: 1_000 };

const answer = (body: unknown, status = 200): Response =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

const stub = (response: Response) => {
  const fetchMock = vi.fn(async (..._args: unknown[]) => response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

describe('server-logs window client', () => {
  // CI exports other *_SERVICE_URL vars, which makes the host allowlist non-empty and would reject the test host; set the same env production uses.
  beforeAll(() => vi.stubEnv('SERVER_LOGS_SERVICE_URL', TARGET.url));
  afterAll(() => vi.unstubAllEnvs());

  afterEach(() => vi.unstubAllGlobals());

  it('calls the internal route with the service token and refuses redirects', async () => {
    const fetchMock = stub(answer({ rows: [], truncated: false }));
    await fetchLogWindow(TARGET, { ...QUERY, requestId: 'req-1' });
    const [url, init] = fetchMock.mock.calls[0] as [URL | string, RequestInit];
    const called = new URL(String(url));
    expect(called.pathname).toBe('/api/v1/internal/server-logs/window');
    expect(called.searchParams.get('services')).toBe('nginx,auth-service');
    expect(called.searchParams.get('requestId')).toBe('req-1');
    expect(init.redirect).toBe('error');
    expect(init.headers).toEqual({ Authorization: 'Service test-token' });
  });

  it('keeps who, address and action, and nothing outside the allow-list', async () => {
    const secret = ['pass', 'word=', 'x'.repeat(8)].join('');
    stub(
      answer({
        rows: [
          {
            time: QUERY.from.toISOString(),
            service: 'auth-service',
            level: 'ERROR',
            status: 401,
            method: 'POST',
            route: `/api/v1/auth/login?${secret}`,
            userId: 'user-id',
            username: 'mona',
            email: 'mona@example.com',
            ip: '203.0.113.7',
            statement: { verb: 'SELECT', tables: ['users'], literal: 'x' },
            message: 'raw line',
          },
          { time: 'not a time', service: 'auth-service', level: 'INFO' },
          { time: QUERY.from.toISOString(), service: 'unknown-service', level: 'INFO' },
        ],
        truncated: true,
      }),
    );
    const result = await fetchLogWindow(TARGET, QUERY);
    expect(result.truncated).toBe(true);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      username: 'mona',
      email: 'mona@example.com',
      ip: '203.0.113.7',
      method: 'POST',
      statement: { verb: 'SELECT', tables: ['users'] },
    });
    const stored = JSON.stringify(result.rows);
    expect(stored).not.toContain('raw line');
    expect(stored).not.toContain('literal');
    expect(stored).not.toContain('x'.repeat(8));
  });

  it.each([
    ['a refusal', answer({}, 401), 'service-unreachable'],
    ['a wrong shape', answer({ rows: 'no' }), 'bad-response'],
    ['not JSON', answer('<html>'), 'bad-response'],
    ['an oversized body', answer('x'.repeat(300_000)), 'bad-response'],
  ])('reports %s', async (_name, response, reason) => {
    stub(response);
    await expect(fetchLogWindow(TARGET, QUERY)).rejects.toMatchObject({ reason });
  });

  it('reports a timeout', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: unknown, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      ),
    );
    await expect(fetchLogWindow({ ...TARGET, timeoutMs: 10 }, QUERY)).rejects.toMatchObject({
      reason: 'timeout',
    });
  });
});
