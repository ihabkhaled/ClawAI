import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '@claw/shared-types';
import { handleListActions, handleListHeartbeats } from '../admin-watchdog-alerts.routes';
import { HttpError } from '../http-error';
import type { WatchdogDashboardReaderPort } from '../../types/ports.types';
import type { WatcherSnapshot } from '../../../self-protection/index';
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
    const heartbeats = await handleListHeartbeats(
      bearer(UserRole.ADMIN),
      reader,
      undefined,
      () => [],
    );
    expect(heartbeats.statusCode).toBe(200);
    expect(Array.isArray(heartbeats.body)).toBe(true);

    await handleListActions(bearer(UserRole.ADMIN), '25', reader);
    expect(reader.lastLimit).toBe(25);
    await expect(handleListActions(bearer(UserRole.ADMIN), '5000', reader)).rejects.toMatchObject({
      statusCode: 400,
    });
  });
});

describe('GET /api/admin/watchdog/heartbeats shape', () => {
  beforeEach(() => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
  });
  afterEach(() => {
    delete process.env['JWT_SECRET'];
  });

  const row = (over: Partial<WatcherSnapshot>): WatcherSnapshot => ({
    name: 'log',
    domain: 'log',
    state: 'active',
    reason: null,
    message: 'ok',
    lastHeartbeatAt: new Date('2026-12-06T10:00:00.000Z'),
    intervalSeconds: 5,
    ...over,
  });

  it('returns one bare-array row per dashboard domain, merging the last event time', async () => {
    const snapshot = [
      row({}),
      row({
        name: 'nginx',
        domain: 'nginx',
        state: 'idle',
        reason: 'input-missing:cert',
        message: 'no cert',
      }),
      row({
        name: 'mcp',
        domain: 'mcp',
        state: 'silenced',
        reason: 'heartbeat-stale',
        lastHeartbeatAt: null,
      }),
    ];
    const result = await handleListHeartbeats(
      bearer(UserRole.ADMIN),
      reader,
      undefined,
      () => snapshot,
    );
    const body = result.body as Record<string, unknown>[];
    expect(body).toHaveLength(12);
    expect(body.find((r) => r['domain'] === 'log')).toEqual({
      domain: 'log',
      state: 'active',
      reason: null,
      message: 'ok',
      lastHeartbeatAt: '2026-12-06T10:00:00.000Z',
      lastEventAt: '2026-12-06T00:00:00.000Z',
      lastSeenAt: '2026-12-06T10:00:00.000Z',
      severity: 'low',
      intervalSeconds: 5,
    });
    expect(body.find((r) => r['domain'] === 'nginx')).toMatchObject({
      state: 'idle',
      reason: 'input-missing:cert',
      severity: 'medium',
      lastHeartbeatAt: '2026-12-06T10:00:00.000Z',
      lastEventAt: null,
    });
    expect(body.find((r) => r['domain'] === 'mcp')).toMatchObject({
      state: 'silenced',
      severity: 'critical',
      lastHeartbeatAt: null,
    });
  });

  it('falls back to the last event time and marks a domain with no registry row silenced', async () => {
    const result = await handleListHeartbeats(bearer(UserRole.ADMIN), reader, undefined, () => []);
    const body = result.body as Record<string, unknown>[];
    expect(body.find((r) => r['domain'] === 'log')).toMatchObject({
      state: 'silenced',
      reason: 'not-reporting',
      lastHeartbeatAt: null,
      lastEventAt: '2026-12-06T00:00:00.000Z',
      lastSeenAt: '2026-12-06T00:00:00.000Z',
    });
  });
});
