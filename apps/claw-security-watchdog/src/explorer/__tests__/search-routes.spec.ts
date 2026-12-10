import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '@claw/shared-types';
import {
  TEST_JWT_SECRET,
  signTestAccessToken,
} from '../../alerting/http/__tests__/support/sign-test-token';
import { handleWatchdogAlertingRequest } from '../../alerting/http/server';
import { lookupSessionState } from '../../alerting/http/session-state-lookup';
import { fakeSearchReader, type FakeSearchReader } from './support/fake-search-reader';

vi.mock('../../alerting/http/session-state-lookup', () => ({
  lookupSessionState: vi.fn(async () => ({ revoked: false, passwordChangeSatisfied: false })),
}));

const bearer = (role: UserRole, mustChangePassword = false): string =>
  `Bearer ${signTestAccessToken({ role, mustChangePassword })}`;

const ALERT_ID = '0b6f3a1e-1111-4222-8333-444455556666';

const ROUTES = [
  'alerts/search',
  `alerts/${ALERT_ID}`,
  'actions/search',
  'export?dataset=events&format=csv',
  'export?dataset=alerts&format=json',
  'export?dataset=actions&format=csv',
  'export?dataset=history&format=json',
  'export?dataset=report&format=md',
];

describe('search and export routes through the HTTP handler', () => {
  let server: Server;
  let base: string;
  let reader: FakeSearchReader;
  const call = (path: string, authorization?: string, method = 'GET'): Promise<Response> =>
    fetch(`${base}/api/admin/watchdog/${path}`, {
      method,
      headers: authorization === undefined ? {} : { authorization },
    });

  beforeEach(async () => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
    reader = fakeSearchReader();
    reader.detail = {} as NonNullable<FakeSearchReader['detail']>;
    server = createServer((request, response) => {
      void handleWatchdogAlertingRequest(
        request,
        response,
        undefined,
        undefined,
        undefined,
        reader,
      ).then((handled) => {
        if (!handled) {
          response.statusCode = 404;
          response.end();
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    delete process.env['JWT_SECRET'];
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it.each(ROUTES)('%s refuses everyone but a live admin', async (route) => {
    expect((await call(route)).status).toBe(401);
    expect((await call(route, 'Bearer not-a-token')).status).toBe(401);
    expect((await call(route, bearer(UserRole.USER))).status).toBe(403);
    expect((await call(route, bearer(UserRole.ADMIN, true))).status).toBe(403);
    vi.mocked(lookupSessionState).mockResolvedValueOnce({
      revoked: true,
      passwordChangeSatisfied: false,
    });
    expect((await call(route, bearer(UserRole.ADMIN))).status).toBe(401);
    expect(reader.calls).toBe(0);
    expect((await call(route, bearer(UserRole.ADMIN))).status).toBe(200);
    expect((await call(route, bearer(UserRole.ADMIN), 'POST')).status).toBe(404);
  });

  it('sends an export as an uncacheable attachment', async () => {
    const response = await call('export?dataset=events&format=csv', bearer(UserRole.ADMIN));
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('content-disposition')).toMatch(
      /^attachment; filename="watchdog-events-\d{8}-\d{4}\.csv"; filename\*=UTF-8''/,
    );
    expect(response.headers.get('x-watchdog-export-truncated')).toBe('false');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await response.text()).toContain('"probe-succeeded"');
  });

  it('answers the page shape and a 400 for a bad parameter', async () => {
    const ok = await call('alerts/search?q=ssh', bearer(UserRole.ADMIN));
    expect(await ok.json()).toMatchObject({ total: 0, facets: { verdict: [] } });
    const bad = await call('actions/search?outcome=NOPE', bearer(UserRole.ADMIN));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ code: 'INVALID_QUERY' });
  });
});
