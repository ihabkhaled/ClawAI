import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '@claw/shared-types';
import {
  handleAckAlert,
  handleListActions,
  handleListAlerts,
  handleListHeartbeats,
} from '../admin-watchdog-alerts.routes';
import { authenticateLiveAdmin } from '../authenticate-admin-request';
import { HttpError } from '../http-error';
import type { SessionStateLookup } from '../session-state-lookup';
import { FakeAlertStore } from '../../__tests__/support/fake-alert-store';
import type { WatchdogDashboardReaderPort } from '../../types/ports.types';
import { TEST_JWT_SECRET, signTestAccessToken } from './support/sign-test-token';

const reader: WatchdogDashboardReaderPort = {
  listHeartbeats: async () => [],
  listActions: async () => [],
};

const header = (extra: { mustChangePassword?: boolean } = {}) =>
  `Bearer ${signTestAccessToken({ role: UserRole.ADMIN, sessionId: 'session-9', ...extra })}`;

const live: SessionStateLookup = async () => ({ revoked: false, passwordChangeSatisfied: false });
const revoked: SessionStateLookup = async () => ({ revoked: true, passwordChangeSatisfied: false });
const unreachable: SessionStateLookup = async () => {
  throw new HttpError(503, 'SESSION_CHECK_UNAVAILABLE', 'down');
};

describe('authenticateLiveAdmin', () => {
  beforeEach(() => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
  });
  afterEach(() => {
    delete process.env['JWT_SECRET'];
  });

  it('asks about the token session and admits a live one', async () => {
    const lookup = vi.fn(live);
    const admin = await authenticateLiveAdmin(header(), lookup);
    expect(lookup).toHaveBeenCalledWith('session-9');
    expect(admin.sessionId).toBe('session-9');
  });

  it('refuses a revoked session with 401 even though the token is still signed', async () => {
    await expect(authenticateLiveAdmin(header(), revoked)).rejects.toMatchObject({
      statusCode: 401,
      errorCode: 'SESSION_REVOKED',
    });
  });

  it('refuses when the session cannot be checked, never admits', async () => {
    await expect(authenticateLiveAdmin(header(), unreachable)).rejects.toMatchObject({
      statusCode: 503,
    });
  });

  it('refuses a token minted with a pending password change until it is satisfied', async () => {
    await expect(
      authenticateLiveAdmin(header({ mustChangePassword: true }), live),
    ).rejects.toMatchObject({ statusCode: 403, errorCode: 'PASSWORD_CHANGE_REQUIRED' });
    const satisfied: SessionStateLookup = async () => ({
      revoked: false,
      passwordChangeSatisfied: true,
    });
    await expect(
      authenticateLiveAdmin(header({ mustChangePassword: true }), satisfied),
    ).resolves.toMatchObject({ mustChangePassword: true });
  });

  it('does not ask auth-service about a request that failed the local checks', async () => {
    const lookup = vi.fn(live);
    await expect(authenticateLiveAdmin(undefined, lookup)).rejects.toMatchObject({
      statusCode: 401,
    });
    const user = `Bearer ${signTestAccessToken({ role: UserRole.USER })}`;
    await expect(authenticateLiveAdmin(user, lookup)).rejects.toMatchObject({ statusCode: 403 });
    expect(lookup).not.toHaveBeenCalled();
  });
});

describe('a revoked session is refused on all four dashboard routes', () => {
  beforeEach(() => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
  });
  afterEach(() => {
    delete process.env['JWT_SECRET'];
  });

  const calls: Array<[string, (lookup: SessionStateLookup) => Promise<unknown>]> = [
    ['alerts', (l) => handleListAlerts(header(), null, new FakeAlertStore(), l)],
    ['ack', (l) => handleAckAlert(header(), 'abc', new FakeAlertStore(), l)],
    ['heartbeats', (l) => handleListHeartbeats(header(), reader, l)],
    ['actions', (l) => handleListActions(header(), null, reader, l)],
  ];

  it.each(calls)('%s: 401 when revoked, 503 when unverifiable', async (_name, call) => {
    await expect(call(revoked)).rejects.toMatchObject({ statusCode: 401 });
    await expect(call(unreachable)).rejects.toMatchObject({ statusCode: 503 });
  });
});
