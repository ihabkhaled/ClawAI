import type { IncomingMessage } from 'node:http';

import { UserRole } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  signTestAccessToken,
  TEST_JWT_SECRET,
} from '../../alerting/http/__tests__/support/sign-test-token';
import type { OperationsDeps } from '../operations-deps';
import { routeOperations } from '../operations.routes';

const NOW = new Date('2026-12-11T10:00:00.000Z');
const PATHS = ['on-call', 'posture', 'ops-status'];

beforeEach(() => {
  process.env['JWT_SECRET'] = TEST_JWT_SECRET;
});
afterEach(() => {
  delete process.env['JWT_SECRET'];
});

let reads = 0;

function deps(over: Partial<OperationsDeps> = {}): OperationsDeps {
  const nothing = { count: 0, examples: [] };
  return {
    sessions: async () => ({ revoked: false, passwordChangeSatisfied: false }),
    now: () => NOW,
    watchers: () => ({ allReporting: true, total: 1, reporting: 1, problems: [] }),
    onCall: {
      urgentAlerts: async () => {
        reads += 1;
        return { alerts: [], total: 0 };
      },
    },
    exposureTarget: () => 'site.example',
    exposure: { load: async () => null, save: async () => {} },
    exploitWatch: { load: async () => null },
    deployments: {
      latest: async () => [{ at: NOW, sha: 'a'.repeat(40), services: ['frontend'] }],
    },
    countAlerts: async () => 2,
    postureReader: {
      succeededAttacks: async () => nothing,
      urgentOpenAlerts: async () => nothing,
      oldOpenAlerts: async () => nothing,
    },
    postureStore: { load: async () => null, save: async () => {}, history: async () => [] },
    ...over,
  };
}

function call(
  path: string,
  authorization: string | undefined,
  method = 'GET',
  over: Partial<OperationsDeps> = {},
): ReturnType<typeof routeOperations> {
  const request = { method, headers: { authorization } } as unknown as IncomingMessage;
  return routeOperations(
    request,
    new URL(`http://watchdog.internal/api/admin/watchdog/${path}`),
    deps(over),
  );
}

const asRole = (role: UserRole): string => `Bearer ${signTestAccessToken({ role })}`;

describe('operations routes', () => {
  it.each(PATHS)('%s refuses a caller with no token', async (path) => {
    await expect(call(path, undefined)).rejects.toMatchObject({ statusCode: 401 });
  });

  it.each(PATHS)('%s refuses a signed-in user who is not an admin', async (path) => {
    reads = 0;
    await expect(call(path, asRole(UserRole.VIEWER))).rejects.toMatchObject({ statusCode: 403 });
    expect(reads).toBe(0);
  });

  it.each(PATHS)('%s refuses a revoked session', async (path) => {
    await expect(
      call(path, asRole(UserRole.ADMIN), 'GET', {
        sessions: async () => ({ revoked: true, passwordChangeSatisfied: false }),
      }),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it('answers the on-call view', async () => {
    const result = await call('on-call', asRole(UserRole.ADMIN));
    expect(result?.body).toMatchObject({
      watchers: { allReporting: true },
      alerts: [],
      total: 0,
      lastDeployment: { sha: 'a'.repeat(40) },
    });
  });

  it('answers the operations status', async () => {
    const result = await call('ops-status', asRole(UserRole.ADMIN));
    expect(result?.body).toMatchObject({
      exposure: { hostname: 'site.example', report: null },
      exploitWatch: null,
      deployments: [{ alertsHourBefore: 2, alertsHourAfter: 2 }],
    });
  });

  it('scores the month and refuses a bad one', async () => {
    const result = await call('posture', asRole(UserRole.ADMIN));
    expect(result?.body).toMatchObject({ month: '2026-12', isCurrent: true });
    await expect(call('posture?month=nope', asRole(UserRole.ADMIN))).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it.each(['alerts', 'constructor', '__proto__', 'on-call/extra'])(
    'leaves %s to others',
    async (path) => {
      expect(await call(path, undefined)).toBeNull();
    },
  );

  it('is read-only', async () => {
    expect(await call('on-call', asRole(UserRole.ADMIN), 'POST')).toBeNull();
  });

  it('takes no target from the caller', async () => {
    const result = await call('ops-status?hostname=evil.example', asRole(UserRole.ADMIN));
    expect(result?.body).toMatchObject({ exposure: { hostname: 'site.example' } });
  });
});
