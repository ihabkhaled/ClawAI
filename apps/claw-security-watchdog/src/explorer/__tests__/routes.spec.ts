import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '@claw/shared-types';
import { handleWatchdogAlertingRequest } from '../../alerting/http/server';
import {
  TEST_JWT_SECRET,
  signTestAccessToken,
} from '../../alerting/http/__tests__/support/sign-test-token';
import {
  handleInsights,
  handleSearchEvents,
  handleSearchHeartbeatHistory,
} from '../explorer.routes';
import type {
  EventsQuery,
  EventsResult,
  ExplorerReaderPort,
  HistoryResult,
  InsightsResult,
} from '../explorer.types';

vi.mock('../../alerting/http/session-state-lookup', () => ({
  lookupSessionState: vi.fn(async () => ({ revoked: false, passwordChangeSatisfied: false })),
}));

const emptyEvents: EventsResult = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 25,
  totalPages: 0,
  facets: { severity: [], domain: [], source: [], kind: [], verdict: [], outcome: [] },
};
const emptyHistory: HistoryResult = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 25,
  totalPages: 0,
  facets: { domain: [], state: [], severity: [] },
};

function fakeReader(): ExplorerReaderPort & { lastEvents: EventsQuery | null; calls: number } {
  const reader = {
    lastEvents: null as EventsQuery | null,
    calls: 0,
    async searchEvents(query: EventsQuery): Promise<EventsResult> {
      reader.calls += 1;
      reader.lastEvents = query;
      return emptyEvents;
    },
    async searchHistory(): Promise<HistoryResult> {
      reader.calls += 1;
      return emptyHistory;
    },
    async insights(window: '24h' | '7d' | '30d'): Promise<InsightsResult> {
      reader.calls += 1;
      return {
        window,
        totals: { events: 0, bySeverity: { low: 0, medium: 0, high: 0, critical: 0 } },
        timeline: [],
        topSources: [],
        topKinds: [],
        topDomains: [],
        anomalies: [],
      };
    },
  };
  return reader;
}

const bearer = (role: UserRole): string => `Bearer ${signTestAccessToken({ role })}`;

describe('explorer routes (handlers)', () => {
  beforeEach(() => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
  });
  afterEach(() => {
    delete process.env['JWT_SECRET'];
  });

  const none = new URLSearchParams();

  it('answer 401 without a token and never touch the reader', async () => {
    const reader = fakeReader();
    await expect(handleSearchEvents(undefined, none, reader)).rejects.toMatchObject({
      statusCode: 401,
    });
    await expect(handleSearchHeartbeatHistory(undefined, none, reader)).rejects.toMatchObject({
      statusCode: 401,
    });
    await expect(handleInsights(undefined, none, reader)).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(reader.calls).toBe(0);
  });

  it('answer 403 to a signed-in non-admin and never touch the reader', async () => {
    const reader = fakeReader();
    const token = bearer(UserRole.USER);
    await expect(handleSearchEvents(token, none, reader)).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(handleSearchHeartbeatHistory(token, none, reader)).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(handleInsights(token, none, reader)).rejects.toMatchObject({ statusCode: 403 });
    expect(reader.calls).toBe(0);
  });

  it('answer 400 for bad parameters, after authentication', async () => {
    const reader = fakeReader();
    const token = bearer(UserRole.ADMIN);
    await expect(
      handleSearchEvents(token, new URLSearchParams('from=nope'), reader),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: 'INVALID_DATE' });
    await expect(
      handleSearchEvents(token, new URLSearchParams('pageSize=101'), reader),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      handleSearchHeartbeatHistory(token, new URLSearchParams('state=gone'), reader),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      handleInsights(token, new URLSearchParams('window=1y'), reader),
    ).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(reader.calls).toBe(0);
  });

  it('redact credentials in the raw evidence of listed events', async () => {
    const reader = fakeReader();
    const item = {
      id: 'e1',
      source: '1.2.3.4',
      summary: 'GET /x?token=abc123 refused',
      evidence: { authorization: 'plain-value', line: 'GET /x?password=hunter2 HTTP/1.1' },
    };
    reader.searchEvents = async () =>
      ({ ...emptyEvents, items: [item] }) as unknown as EventsResult;
    const response = await handleSearchEvents(bearer(UserRole.ADMIN), none, reader);
    expect(response.body).toMatchObject({
      items: [
        {
          id: 'e1',
          source: '1.2.3.4',
          summary: 'GET /x?token=[REDACTED] refused',
          evidence: { authorization: '[REDACTED]', line: 'GET /x?password=[REDACTED] HTTP/1.1' },
        },
      ],
    });
  });

  it('answer 200 with the reader result for an admin', async () => {
    const reader = fakeReader();
    const token = bearer(UserRole.ADMIN);
    const events = await handleSearchEvents(
      token,
      new URLSearchParams('q=ssh&severity=high'),
      reader,
    );
    expect(events).toEqual({ statusCode: 200, body: emptyEvents });
    expect(reader.lastEvents).toMatchObject({ q: 'ssh', severity: ['high'] });
    expect((await handleSearchHeartbeatHistory(token, none, reader)).body).toEqual(emptyHistory);
    const insights = await handleInsights(token, new URLSearchParams('window=7d'), reader);
    expect(insights.body).toMatchObject({ window: '7d', anomalies: [] });
  });
});

describe('explorer routes over HTTP', () => {
  let server: Server;
  let base: string;
  const reader = fakeReader();

  beforeEach(async () => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
    server = createServer((request, response) => {
      void handleWatchdogAlertingRequest(request, response, undefined, undefined, reader).then(
        (handled) => {
          if (!handled) {
            response.statusCode = 404;
            response.end();
          }
        },
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    delete process.env['JWT_SECRET'];
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('routes the three paths and shapes a 400 as {code,message}', async () => {
    const headers = { authorization: bearer(UserRole.ADMIN) };
    const ok = await fetch(`${base}/api/admin/watchdog/events?page=1`, { headers });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ total: 0, facets: { severity: [] } });
    expect((await fetch(`${base}/api/admin/watchdog/heartbeats/history`, { headers })).status).toBe(
      200,
    );
    expect(
      (await fetch(`${base}/api/admin/watchdog/insights?window=30d`, { headers })).status,
    ).toBe(200);

    const bad = await fetch(`${base}/api/admin/watchdog/events?to=zzz`, { headers });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ code: 'INVALID_DATE', message: expect.any(String) });

    expect((await fetch(`${base}/api/admin/watchdog/events`)).status).toBe(401);
    expect(
      (
        await fetch(`${base}/api/admin/watchdog/events`, {
          headers: { authorization: bearer(UserRole.USER) },
        })
      ).status,
    ).toBe(403);
  });

  it('does not route other methods or sub-paths', async () => {
    const headers = { authorization: bearer(UserRole.ADMIN) };
    expect(
      (await fetch(`${base}/api/admin/watchdog/events`, { method: 'POST', headers })).status,
    ).toBe(404);
    expect((await fetch(`${base}/api/admin/watchdog/events/extra`, { headers })).status).toBe(404);
  });
});
