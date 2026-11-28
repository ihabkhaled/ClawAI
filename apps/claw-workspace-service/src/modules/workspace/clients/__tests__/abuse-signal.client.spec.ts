import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { guardedFetch } from '../../../../common/utilities/guarded-fetch.utility';
import { AbuseSignalClient } from '../abuse-signal.client';

vi.mock('../../../../common/utilities/guarded-fetch.utility', () => ({ guardedFetch: vi.fn() }));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      AUTH_SERVICE_URL: 'http://auth:4001',
      INTER_SERVICE_AUTH_TOKEN: 'x'.repeat(40),
    }),
  },
}));

const send = vi.mocked(guardedFetch);
const TOKEN = 'x'.repeat(40);
const accepted = (): Response => new Response('{"accepted":true}', { status: 202 });

describe('AbuseSignalClient (workspace-service)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-28T12:00:00Z'));
    send.mockReset();
    send.mockImplementation(async () => accepted());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('reports through guardedFetch with the service token, a deadline and a strict body', async () => {
    new AbuseSignalClient().reportSsrfRefusal('user-1', '10.0.0.8');
    await vi.advanceTimersByTimeAsync(0);

    expect(send).toHaveBeenCalledTimes(1);
    const [base, url, init] = send.mock.calls[0]!;
    expect(base).toBe('http://auth:4001');
    expect(url).toBe('http://auth:4001/api/v1/internal/abuse/signals');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({ Authorization: `Service ${TOKEN}` });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(init?.body))).toEqual({
      userId: 'user-1',
      code: 'SSRF_REFUSED',
      source: 'workspace-service',
    });
  });

  it.each([undefined, null, '', '   '])(
    'never reports an anonymous request (%j)',
    async (userId) => {
      new AbuseSignalClient().reportSsrfRefusal(userId, '10.0.0.8');
      await vi.advanceTimersByTimeAsync(0);
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('sends at most one report per user per minute and lets a new minute through', async () => {
    const client = new AbuseSignalClient();
    client.reportSsrfRefusal('user-1', 'a');
    client.reportSsrfRefusal('user-1', 'b');
    client.reportSsrfRefusal('user-2', 'a');
    await vi.advanceTimersByTimeAsync(0);
    expect(send).toHaveBeenCalledTimes(2);

    vi.setSystemTime(new Date('2026-11-28T12:00:59Z'));
    client.reportSsrfRefusal('user-1', 'a');
    expect(send).toHaveBeenCalledTimes(2);

    vi.setSystemTime(new Date('2026-11-28T12:01:01Z'));
    client.reportSsrfRefusal('user-1', 'a');
    await vi.advanceTimersByTimeAsync(0);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('swallows a network failure and a refusal from auth-service without throwing', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const client = new AbuseSignalClient();
    send.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
    expect(() => client.reportSsrfRefusal('user-1', 'a')).not.toThrow();
    send.mockResolvedValueOnce(new Response('', { status: 401 }));
    expect(() => client.reportSsrfRefusal('user-2', 'a')).not.toThrow();
    await vi.advanceTimersByTimeAsync(0);

    expect(warn).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(TOKEN);
  });

  it('returns at once: a hanging auth-service never holds the caller', () => {
    send.mockReturnValue(new Promise(() => {}));
    expect(new AbuseSignalClient().reportSsrfRefusal('user-1', 'a')).toBeUndefined();
  });

  it('logs the host only, never the token or the user', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    new AbuseSignalClient().reportSsrfRefusal('user-1', '10.0.0.8');
    await vi.advanceTimersByTimeAsync(0);

    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0]?.[0]);
    expect(line).toContain('host=10.0.0.8');
    expect(line).not.toContain(TOKEN);
    expect(line).not.toContain('user-1');
  });
});
