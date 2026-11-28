import { Logger } from '@nestjs/common';
import { httpRequest } from '@claw/shared-utilities';

import { AbuseSignalClient } from '../abuse-signal.client';

vi.mock('@claw/shared-utilities', () => ({
  httpRequest: vi.fn(),
  declaredHost: vi.fn(() => new Set(['auth:4001'])),
}));

const http = vi.mocked(httpRequest);
const TOKEN = 'x'.repeat(40);

describe('AbuseSignalClient', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-28T12:00:00Z'));
    http.mockReset();
    http.mockResolvedValue({ ok: true, status: 202, data: { accepted: true } });
    Object.assign(process.env, {
      AUTH_SERVICE_URL: 'http://auth:4001',
      CHAT_SERVICE_URL: 'http://chat:4002',
      CONNECTOR_SERVICE_URL: 'http://connector:4003',
      FILE_SERVICE_URL: 'http://file:4004',
      FILE_GENERATION_SERVICE_URL: 'http://filegen:4005',
      INTER_SERVICE_AUTH_TOKEN: TOKEN,
      JWT_SECRET: 'y'.repeat(40),
      LIVE_DATABASE_URL: 'postgres://x',
      REDIS_URL: 'redis://x',
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports an SSRF refusal for a user with the service token, a 2 s deadline and a strict body', async () => {
    new AbuseSignalClient().reportSsrfRefusal('user-1', 'internal.example');
    await vi.waitFor(() => expect(http).toHaveBeenCalledTimes(1));
    const call = http.mock.calls[0]![0];
    expect(call.url).toBe('http://auth:4001/api/v1/internal/abuse/signals');
    expect(call.method).toBe('POST');
    expect(call.headers).toEqual({ Authorization: `Service ${TOKEN}` });
    expect(call.timeoutMs).toBe(2000);
    expect(call.body).toEqual({
      userId: 'user-1',
      code: 'SSRF_REFUSED',
      source: 'live-service',
    });
  });

  it.each([undefined, null, '', '   '])('never reports an anonymous request (%j)', (userId) => {
    new AbuseSignalClient().reportSsrfRefusal(userId, 'internal.example');
    expect(http).not.toHaveBeenCalled();
  });

  it('sends at most one report per user per minute and lets a new minute through', async () => {
    const client = new AbuseSignalClient();
    client.reportSsrfRefusal('user-1', 'a.example');
    client.reportSsrfRefusal('user-1', 'b.example');
    client.reportSsrfRefusal('user-1', 'c.example');
    await vi.waitFor(() => expect(http).toHaveBeenCalledTimes(1));
    client.reportSsrfRefusal('user-2', 'a.example');
    await vi.waitFor(() => expect(http).toHaveBeenCalledTimes(2));

    vi.setSystemTime(new Date('2026-11-28T12:00:59Z'));
    client.reportSsrfRefusal('user-1', 'a.example');
    expect(http).toHaveBeenCalledTimes(2);

    vi.setSystemTime(new Date('2026-11-28T12:01:01Z'));
    client.reportSsrfRefusal('user-1', 'a.example');
    await vi.waitFor(() => expect(http).toHaveBeenCalledTimes(3));
  });

  it('swallows a network failure and a refusal from auth-service without throwing', async () => {
    const client = new AbuseSignalClient();
    http.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
    expect(() => client.reportSsrfRefusal('user-1', 'a.example')).not.toThrow();
    await vi.waitFor(() => expect(http).toHaveBeenCalledTimes(1));

    http.mockResolvedValueOnce({ ok: false, status: 401, data: {} });
    expect(() => client.reportSsrfRefusal('user-2', 'a.example')).not.toThrow();
    await vi.waitFor(() => expect(http).toHaveBeenCalledTimes(2));
  });

  it('returns before the call finishes: a hanging auth-service never holds the caller', () => {
    http.mockReturnValue(new Promise(() => {}));
    const client = new AbuseSignalClient();
    expect(client.reportSsrfRefusal('user-1', 'a.example')).toBeUndefined();
  });

  it('logs the host only, never the service token', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    new AbuseSignalClient().reportSsrfRefusal('user-1', 'internal.example');
    await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
    const line = String(log.mock.calls[0]?.[0]);
    expect(line).toContain('host=internal.example');
    expect(line).not.toContain(TOKEN);
    expect(line).not.toContain('user-1');
    log.mockRestore();
  });
});
