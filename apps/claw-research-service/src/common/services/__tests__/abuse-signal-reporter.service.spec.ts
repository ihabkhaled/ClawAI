import { Logger } from '@nestjs/common';
import { httpRequest } from '@claw/shared-utilities';
import type * as SharedUtilities from '@claw/shared-utilities';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PinnedAddress } from '../../types/ip-address.types';
import { hostResolution } from '../../utilities/dns-guard.utility';
import { AbuseSignalReporter } from '../abuse-signal-reporter.service';

vi.mock('@claw/shared-utilities', async (importOriginal) => ({
  ...(await importOriginal<typeof SharedUtilities>()),
  httpRequest: vi.fn(),
  declaredHost: vi.fn(() => new Set(['auth:4001'])),
}));
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      AUTH_SERVICE_URL: 'http://auth:4001',
      INTER_SERVICE_AUTH_TOKEN: 'x'.repeat(40),
    }),
  },
}));

const http = vi.mocked(httpRequest);
const TOKEN = 'x'.repeat(40);
const stubbed = hostResolution.resolve;
const METADATA = 'http://169.254.169.254/latest/meta-data';

/** Lets the reporter's fire-and-forget chain (classification, then the call) run to its end. */
const settle = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};

describe('AbuseSignalReporter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-28T12:00:00Z'));
    http.mockReset();
    http.mockResolvedValue({ ok: true, status: 202, data: { accepted: true } });
  });

  afterEach(() => {
    hostResolution.resolve = stubbed;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('reports a user whose URL points inside our network: service token, 2 s deadline, strict body', async () => {
    new AbuseSignalReporter().reportRefusedUserUrl('user-1', METADATA);
    await settle();

    expect(http).toHaveBeenCalledTimes(1);
    const call = http.mock.calls[0]![0];
    expect(call.url).toBe('http://auth:4001/api/v1/internal/abuse/signals');
    expect(call.method).toBe('POST');
    expect(call.headers).toEqual({ Authorization: `Service ${TOKEN}` });
    expect(call.timeoutMs).toBe(2000);
    expect(call.body).toEqual({
      userId: 'user-1',
      code: 'SSRF_REFUSED',
      source: 'research-service',
    });
  });

  it('reports a public-looking name that resolves to a private address', async () => {
    hostResolution.resolve = (): Promise<PinnedAddress[]> =>
      Promise.resolve([{ address: '10.0.0.1', family: 4 }]);
    new AbuseSignalReporter().reportRefusedUserUrl('user-1', 'https://127.0.0.1.nip.io/x');
    await settle();
    expect(http).toHaveBeenCalledTimes(1);
  });

  it.each(['https://example.com/missing', 'https://example.com:8443/', 'not a url'])(
    'never reports a failure that is not an internal target: %s',
    async (url) => {
      new AbuseSignalReporter().reportRefusedUserUrl('user-1', url);
      await settle();
      expect(http).not.toHaveBeenCalled();
    },
  );

  it('does not spend the minute on a public failure: a probe right after it is still reported', async () => {
    const reporter = new AbuseSignalReporter();
    reporter.reportRefusedUserUrl('user-1', 'https://example.com/404');
    reporter.reportRefusedUserUrl('user-1', METADATA);
    await settle();
    expect(http).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, null, '', '   '])(
    'never reports an anonymous request (%j)',
    async (userId) => {
      new AbuseSignalReporter().reportRefusedUserUrl(userId, METADATA);
      await settle();
      expect(http).not.toHaveBeenCalled();
    },
  );

  it('sends at most one report per user per minute and lets a new minute through', async () => {
    const reporter = new AbuseSignalReporter();
    reporter.reportRefusedUserUrl('user-1', METADATA);
    reporter.reportRefusedUserUrl('user-1', 'http://localhost/');
    reporter.reportRefusedUserUrl('user-1', 'http://10.0.0.1/');
    await settle();
    expect(http).toHaveBeenCalledTimes(1);

    reporter.reportRefusedUserUrl('user-2', METADATA);
    await settle();
    expect(http).toHaveBeenCalledTimes(2);

    vi.setSystemTime(new Date('2026-11-28T12:00:59Z'));
    reporter.reportRefusedUserUrl('user-1', METADATA);
    await settle();
    expect(http).toHaveBeenCalledTimes(2);

    vi.setSystemTime(new Date('2026-11-28T12:01:01Z'));
    reporter.reportRefusedUserUrl('user-1', METADATA);
    await settle();
    expect(http).toHaveBeenCalledTimes(3);
  });

  it('swallows a network failure and a refusal from auth-service without throwing', async () => {
    const reporter = new AbuseSignalReporter();
    http.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
    expect(() => reporter.reportRefusedUserUrl('user-1', METADATA)).not.toThrow();
    await settle();
    expect(http).toHaveBeenCalledTimes(1);

    http.mockResolvedValueOnce({ ok: false, status: 401, data: {} });
    expect(() => reporter.reportRefusedUserUrl('user-2', METADATA)).not.toThrow();
    await settle();
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('returns at once: a hanging auth-service never holds the caller', () => {
    http.mockReturnValue(new Promise(() => {}));
    expect(new AbuseSignalReporter().reportRefusedUserUrl('user-1', METADATA)).toBeUndefined();
  });

  it('logs the host only: never the path, the token or the user', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    new AbuseSignalReporter().reportRefusedUserUrl(
      'user-1',
      'http://169.254.169.254/latest/meta-data?token=URLSECRET',
    );
    await settle();
    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0]?.[0]);
    expect(line).toContain('host=169.254.169.254');
    for (const secret of [TOKEN, 'user-1', 'URLSECRET', 'meta-data']) {
      expect(line).not.toContain(secret);
    }
  });
});
