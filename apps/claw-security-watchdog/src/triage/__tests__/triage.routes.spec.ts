import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UserRole } from '@claw/shared-types';
import {
  TEST_JWT_SECRET,
  signTestAccessToken,
} from '../../alerting/http/__tests__/support/sign-test-token';
import { HttpError } from '../../alerting/http/http-error';
import { TAMPER_SOURCE } from '../../explorer/severity.constants';
import { routeTriage } from '../triage.routes';
import { FakeTriageRepository } from './support/fake-triage-repository';

const ALERT_ID = '0b6f3a1e-1111-4222-8333-444455556666';
const OTHER_ID = '0b6f3a1e-1111-4222-8333-444455557777';
const NOW = new Date('2026-12-10T12:00:00.000Z');

const bearer = (role: UserRole = UserRole.ADMIN, mustChangePassword = false): string =>
  `Bearer ${signTestAccessToken({ role, mustChangePassword })}`;

const RULE = { kind: 'attack-signature', reason: 'our own scanner', days: 7 };

const ROUTES: readonly [string, string, unknown][] = [
  ['POST', `alerts/${ALERT_ID}/notes`, { text: 'looked at it' }],
  ['POST', `alerts/${ALERT_ID}/snooze`, { minutes: 60 }],
  ['POST', `alerts/${ALERT_ID}/resolve`, { resolution: 'handled', reason: 'banned' }],
  ['GET', `alerts/${ALERT_ID}/triage`, undefined],
  ['POST', 'alerts-bulk-ack', { ids: [ALERT_ID] }],
  ['GET', 'suppressions', undefined],
  ['POST', 'suppressions', RULE],
  ['POST', `suppressions/${OTHER_ID}/revoke`, undefined],
  ['GET', 'false-positives', undefined],
];

describe('triage routes', () => {
  let server: Server;
  let base: string;
  let repository: FakeTriageRepository;
  let revoked: boolean;

  const call = async (
    method: string,
    path: string,
    body?: unknown,
    authorization: string | null = bearer(),
  ): Promise<{ status: number; body: Record<string, unknown> }> => {
    const response = await fetch(`${base}/api/admin/watchdog/${path}`, {
      method,
      headers: authorization === null ? {} : { authorization },
      ...(body === undefined
        ? {}
        : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };

  beforeEach(async () => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
    revoked = false;
    repository = new FakeTriageRepository();
    repository.addAlert(ALERT_ID);
    server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      // Never HTML, as the real server answers: an error code must not be sniffed as markup.
      response.setHeader('content-type', 'application/json');
      void routeTriage(request, url, {
        repository,
        sessions: async () => ({ revoked, passwordChangeSatisfied: false }),
        now: () => NOW,
      })
        .then((result) => {
          response.statusCode = result?.statusCode ?? 404;
          response.end(JSON.stringify(result?.body ?? {}));
        })
        .catch((error: unknown) => {
          response.statusCode = error instanceof HttpError ? error.statusCode : 500;
          response.end(
            JSON.stringify({ errorCode: error instanceof HttpError ? error.errorCode : 'X' }),
          );
        });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    delete process.env['JWT_SECRET'];
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it.each(ROUTES)('%s %s refuses everyone but a live admin', async (method, path, body) => {
    expect((await call(method, path, body, null)).status).toBe(401);
    expect((await call(method, path, body, 'Bearer not-a-token')).status).toBe(401);
    expect((await call(method, path, body, bearer(UserRole.USER))).status).toBe(403);
    expect((await call(method, path, body, bearer(UserRole.ADMIN, true))).status).toBe(403);
    revoked = true;
    expect((await call(method, path, body)).status).toBe(401);
    expect(repository.audit).toHaveLength(0);
    expect(repository.rules.size).toBe(0);
    expect(repository.triage.size).toBe(0);
  });

  it('leaves other paths and methods alone', async () => {
    expect((await call('GET', 'alerts/search')).status).toBe(404);
    expect((await call('GET', `alerts/${ALERT_ID}`)).status).toBe(404);
    expect((await call('POST', `alerts/${ALERT_ID}/ack`)).status).toBe(404);
    expect((await call('GET', `alerts/${ALERT_ID}/notes`)).status).toBe(404);
  });

  it('adds notes, redacted, and audits who did it', async () => {
    const result = await call('POST', `alerts/${ALERT_ID}/notes`, {
      text: '  saw password=hunter2 in the query  ',
    });
    expect(result.status).toBe(200);
    expect(result.body['notes']).toEqual([
      {
        id: expect.any(String),
        text: 'saw password=[REDACTED] in the query',
        authorId: 'user-1',
        at: NOW.toISOString(),
      },
    ]);
    expect(repository.audit).toEqual([
      { action: 'note-added', targetIds: [ALERT_ID], adminId: 'user-1', at: NOW },
    ]);
  });

  it('snoozes and resolves, and reads both back', async () => {
    expect((await call('GET', `alerts/${ALERT_ID}/triage`)).body).toEqual({
      notes: [],
      snoozedUntil: null,
      resolution: null,
    });
    const until = '2026-12-10T13:00:00.000Z';
    expect((await call('POST', `alerts/${ALERT_ID}/snooze`, { minutes: 60 })).body).toEqual({
      snoozedUntil: until,
    });
    const resolve = { resolution: 'false-positive', reason: 'a search for the word select' };
    expect((await call('POST', `alerts/${ALERT_ID}/resolve`, resolve)).body).toEqual({
      ...resolve,
      at: NOW.toISOString(),
    });
    expect((await call('GET', `alerts/${ALERT_ID}/triage`)).body).toEqual({
      notes: [],
      snoozedUntil: until,
      resolution: { ...resolve, at: NOW.toISOString(), authorId: 'user-1' },
    });
    expect(repository.audit.map((entry) => entry.action)).toEqual(['snoozed', 'resolved']);
  });

  it('does not report a snooze that has run out', async () => {
    repository.triage.set(ALERT_ID, {
      _id: ALERT_ID,
      snooze: { until: new Date(NOW.getTime() - 1), authorId: 'user-1', at: NOW },
    });
    expect((await call('GET', `alerts/${ALERT_ID}/triage`)).body['snoozedUntil']).toBeNull();
  });

  it('groups false positives by kind and pattern', async () => {
    const third = '0b6f3a1e-1111-4222-8333-444455558888';
    repository.addAlert(OTHER_ID);
    repository.addAlert(third, 'path-sweep', null);
    for (const id of [ALERT_ID, OTHER_ID, third]) {
      await call('POST', `alerts/${id}/resolve`, { resolution: 'false-positive', reason: 'ok' });
    }
    expect((await call('GET', 'false-positives')).body).toEqual({
      items: [
        { kind: 'attack-signature', pattern: 'p1', count: 2, lastAt: NOW.toISOString() },
        { kind: 'path-sweep', pattern: null, count: 1, lastAt: NOW.toISOString() },
      ],
    });
  });

  it('acknowledges only the open alerts that exist', async () => {
    repository.addAlert(OTHER_ID);
    const ids = [ALERT_ID, ALERT_ID, OTHER_ID, '0b6f3a1e-1111-4222-8333-444455559999'];
    expect((await call('POST', 'alerts-bulk-ack', { ids })).body).toEqual({ acknowledged: 2 });
    expect((await call('POST', 'alerts-bulk-ack', { ids })).body).toEqual({ acknowledged: 0 });
    expect(repository.audit[0]?.adminId).toBe('user-1');
  });

  it('creates, lists and revokes a suppression', async () => {
    const created = await call('POST', 'suppressions', { ...RULE, pathPrefix: '/search' });
    expect(created.body).toEqual({
      id: expect.any(String),
      kind: 'attack-signature',
      source: null,
      pathPrefix: '/search',
      reason: 'our own scanner',
      authorId: 'user-1',
      createdAt: NOW.toISOString(),
      expiresAt: '2026-12-17T12:00:00.000Z',
      revokedAt: null,
      hits: 0,
    });
    expect((await call('GET', 'suppressions')).body['items']).toEqual([created.body]);
    const path = `suppressions/${String(created.body['id'])}/revoke`;
    expect((await call('POST', path)).body['revokedAt']).toBe(NOW.toISOString());
    expect((await call('POST', path)).body['revokedAt']).toBe(NOW.toISOString());
    expect(repository.audit.map((entry) => entry.action)).toEqual([
      'suppression-created',
      'suppression-revoked',
    ]);
  });

  it('answers 404 for an alert or rule that does not exist', async () => {
    expect((await call('GET', `alerts/${OTHER_ID}/triage`)).status).toBe(404);
    expect((await call('POST', `alerts/${OTHER_ID}/notes`, { text: 'x' })).status).toBe(404);
    expect((await call('POST', `suppressions/${OTHER_ID}/revoke`)).status).toBe(404);
    expect(repository.audit).toHaveLength(0);
  });

  it.each([
    [`alerts/${ALERT_ID}/notes`, {}],
    [`alerts/${ALERT_ID}/notes`, { text: '   ' }],
    [`alerts/${ALERT_ID}/notes`, { text: 'a'.repeat(1001) }],
    [`alerts/${ALERT_ID}/notes`, { text: { $gt: '' } }],
    [`alerts/${ALERT_ID}/notes`, { text: 'x', authorId: 'someone-else' }],
    [`alerts/${ALERT_ID}/notes`, '[1]'],
    [`alerts/${ALERT_ID}/notes`, 'not json'],
    [`alerts/${ALERT_ID}/snooze`, { minutes: 14 }],
    [`alerts/${ALERT_ID}/snooze`, { minutes: 10_081 }],
    [`alerts/${ALERT_ID}/snooze`, { minutes: 20.5 }],
    [`alerts/${ALERT_ID}/snooze`, { minutes: '60' }],
    [`alerts/${ALERT_ID}/resolve`, { resolution: 'ignored', reason: 'x' }],
    [`alerts/${ALERT_ID}/resolve`, { resolution: 'handled', reason: '' }],
    [`alerts/${ALERT_ID}/resolve`, { resolution: 'handled', reason: 'a'.repeat(501) }],
    ['alerts/not-an-id/notes', { text: 'x' }],
    ['alerts/%24ne/notes', { text: 'x' }],
    ['alerts-bulk-ack', { ids: [] }],
    ['alerts-bulk-ack', { ids: Array.from({ length: 201 }, () => ALERT_ID) }],
    ['alerts-bulk-ack', { ids: [{ $ne: null }] }],
    ['alerts-bulk-ack', { ids: ALERT_ID }],
    ['suppressions', { ...RULE, kind: { $ne: '' } }],
    ['suppressions', { ...RULE, kind: 'Not A Kind' }],
    ['suppressions', { ...RULE, source: { $ne: '' } }],
    ['suppressions', { ...RULE, source: TAMPER_SOURCE }],
    ['suppressions', { ...RULE, pathPrefix: 'search' }],
    ['suppressions', { ...RULE, pathPrefix: `/${'a'.repeat(200)}` }],
    ['suppressions', { ...RULE, days: 0 }],
    ['suppressions', { ...RULE, days: 91 }],
    ['suppressions', { ...RULE, reason: undefined }],
    ['suppressions', { ...RULE, hits: 5 }],
    ['suppressions/nope/revoke', undefined],
  ])('refuses bad input to %s: %j', async (path, body) => {
    expect((await call('POST', path, body)).status).toBe(400);
    expect(repository.audit).toHaveLength(0);
  });

  it('refuses an oversized body', async () => {
    const huge = JSON.stringify({ text: 'a'.repeat(70_000) });
    await expect(
      call('POST', `alerts/${ALERT_ID}/notes`, huge).then((result) => result.status),
    ).resolves.toBe(413);
  });
});
