import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '@claw/shared-types';
import { handleListActions, handleListHeartbeats } from '../admin-watchdog-alerts.routes';
import { HttpError } from '../http-error';
import type { WatchdogDashboardReaderPort } from '../../types/ports.types';
import { TEST_JWT_SECRET, signTestAccessToken } from './support/sign-test-token';

// These specs prove each route's own behaviour. The live session check is answered "valid"
// here and proven on its own in authenticate-live-admin.spec.ts.
vi.mock('../session-state-lookup', () => ({
  lookupSessionState: vi.fn(async () => ({ revoked: false, passwordChangeSatisfied: false })),
}));

const reader: WatchdogDashboardReaderPort & { lastLimit: number | null } = {
  lastLimit: null,
  async listHeartbeats() {
    return [{ domain: 'log', lastSeenAt: '2026-12-06T00:00:00.000Z' }];
  },
  async listActions(limit) {
    reader.lastLimit = limit;
    return [];
  },
};

const bearer = (role: UserRole) => `Bearer ${signTestAccessToken({ role })}`;

describe('the dashboard read routes are admin only', () => {
  beforeEach(() => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
    reader.lastLimit = null;
  });
  afterEach(() => {
    delete process.env['JWT_SECRET'];
  });

  it('refuse a request with no token', async () => {
    await expect(handleListHeartbeats(undefined, reader)).rejects.toMatchObject({
      statusCode: 401,
    });
    await expect(handleListActions(undefined, null, reader)).rejects.toThrow(HttpError);
  });

  it('refuse a signed-in user who is not an admin', async () => {
    await expect(handleListHeartbeats(bearer(UserRole.USER), reader)).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(handleListActions(bearer(UserRole.USER), null, reader)).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('answer an admin, and bound the actions limit', async () => {
    const heartbeats = await handleListHeartbeats(bearer(UserRole.ADMIN), reader);
    expect(heartbeats).toEqual({
      statusCode: 200,
      body: [{ domain: 'log', lastSeenAt: '2026-12-06T00:00:00.000Z' }],
    });

    await handleListActions(bearer(UserRole.ADMIN), '25', reader);
    expect(reader.lastLimit).toBe(25);
    await expect(handleListActions(bearer(UserRole.ADMIN), '5000', reader)).rejects.toMatchObject({
      statusCode: 400,
    });
  });
});
