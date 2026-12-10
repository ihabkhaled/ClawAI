import type { IncomingMessage } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '@claw/shared-types';
import {
  TEST_JWT_SECRET,
  signTestAccessToken,
} from '../../alerting/http/__tests__/support/sign-test-token';
import type { SessionStateLookup } from '../../alerting/http/session-state-lookup';
import { routeDashboard } from '../dashboard.routes';
import { emptyDashboardRaw } from './support/empty-dashboard-raw';

const bearer = (role: UserRole, mustChangePassword = false): string =>
  `Bearer ${signTestAccessToken({ role, mustChangePassword })}`;

const live: SessionStateLookup = async () => ({ revoked: false, passwordChangeSatisfied: false });

const request = (authorization?: string, method = 'GET'): IncomingMessage =>
  ({ method, headers: { authorization } }) as unknown as IncomingMessage;

const url = (query = '', path = '/api/admin/watchdog/dashboard'): URL =>
  new URL(`http://watchdog${path}${query}`);

describe('routeDashboard', () => {
  const read = vi.fn(async () => emptyDashboardRaw());
  const deps = { reader: { read }, sessions: live, now: () => new Date('2026-12-10T12:00:00Z') };

  beforeEach(() => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
    read.mockClear();
  });
  afterEach(() => {
    delete process.env['JWT_SECRET'];
  });

  it.each([
    ['no header', undefined, 401],
    ['a bad token', 'Bearer not-a-token', 401],
  ])('refuses %s without reading', async (_name, authorization, statusCode) => {
    await expect(routeDashboard(request(authorization), url(), deps)).rejects.toMatchObject({
      statusCode,
    });
    expect(read).not.toHaveBeenCalled();
  });

  it('refuses a non-admin, a pending password change and a revoked session', async () => {
    await expect(routeDashboard(request(bearer(UserRole.USER)), url(), deps)).rejects.toMatchObject(
      { statusCode: 403 },
    );
    await expect(
      routeDashboard(request(bearer(UserRole.ADMIN, true)), url(), deps),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      routeDashboard(request(bearer(UserRole.ADMIN)), url(), {
        ...deps,
        sessions: async () => ({ revoked: true, passwordChangeSatisfied: false }),
      }),
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    ['', '24h'],
    ['?window=7d', '7d'],
    ['?window=30d', '30d'],
  ])('answers an admin for "%s"', async (query, window) => {
    const result = await routeDashboard(request(bearer(UserRole.ADMIN)), url(query), deps);
    expect(result).toMatchObject({ statusCode: 200, body: { window } });
    expect(read).toHaveBeenCalledWith(window, new Date('2026-12-10T12:00:00Z'));
  });

  it('rejects an unknown window without reading', async () => {
    await expect(
      routeDashboard(request(bearer(UserRole.ADMIN)), url('?window=1y'), deps),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(read).not.toHaveBeenCalled();
  });

  it('lets a failed read fail the request', async () => {
    await expect(
      routeDashboard(request(bearer(UserRole.ADMIN)), url(), {
        ...deps,
        reader: {
          read: async () => {
            throw new Error('mongo down');
          },
        },
      }),
    ).rejects.toThrow('mongo down');
  });

  it('is not its route for another path or method', async () => {
    expect(await routeDashboard(request(undefined, 'POST'), url(), deps)).toBeNull();
    expect(
      await routeDashboard(request(), url('', '/api/admin/watchdog/dashboard/x'), deps),
    ).toBeNull();
  });
});
