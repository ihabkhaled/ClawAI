import { createServer, type Server } from 'node:http';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  JWT_ALGORITHM,
  USER_JWT_AUDIENCE,
  USER_JWT_ISSUER,
  USER_TOKEN_KIND,
} from '@claw/shared-constants';
import { UserRole } from '@claw/shared-types';

/**
 * The dashboard switch end to end: real HTTP, real auth, a fake Mongo document, and the Postgres
 * watcher's own reader on the other side of it.
 */

const JWT_SECRET = 'row-flagging-secret';

const store = vi.hoisted(() => ({ document: null as Record<string, unknown> | null }));
const settingsCollection = {
  findOne: vi.fn(async () => (store.document === null ? null : { ...store.document })),
  findOneAndUpdate: vi.fn(
    async (
      _filter: unknown,
      update: { $set?: Record<string, unknown>; $setOnInsert?: Record<string, unknown> },
    ) => {
      store.document = {
        ...(store.document ?? update.$setOnInsert),
        ...update.$set,
      };
      return { ...store.document };
    },
  ),
};
vi.mock('../../shared/mongo-client.js', () => ({
  getWatchdogSettingsCollection: vi.fn(async () => settingsCollection),
}));

const sessions = vi.hoisted(() => ({
  lookupSessionState: vi.fn(async () => ({ revoked: false, passwordChangeSatisfied: false })),
}));
vi.mock('../../alerting/http/session-state-lookup.js', () => sessions);
vi.mock('../../alerting/http/session-state-lookup', () => sessions);

let server: Server;
let baseUrl: string;

function token(role: UserRole, secret = JWT_SECRET): string {
  return jwt.sign(
    {
      sub: 'admin-1',
      email: 'admin-1@example.com',
      role,
      tokenKind: USER_TOKEN_KIND,
      sessionId: 'session-1',
    },
    secret,
    {
      algorithm: JWT_ALGORITHM,
      audience: USER_JWT_AUDIENCE,
      issuer: USER_JWT_ISSUER,
      expiresIn: '1h',
    },
  );
}

const read = (bearer?: string): Promise<Response> =>
  fetch(`${baseUrl}/api/admin/watchdog/row-flagging`, {
    headers: bearer === undefined ? {} : { Authorization: `Bearer ${bearer}` },
  });

const save = (body: string, bearer?: string): Promise<Response> =>
  fetch(`${baseUrl}/api/admin/watchdog/row-flagging/settings`, {
    method: 'POST',
    headers: bearer === undefined ? {} : { Authorization: `Bearer ${bearer}` },
    body,
  });

beforeAll(async () => {
  process.env['JWT_SECRET'] = JWT_SECRET;
  const { handleWatchdogAlertingRequest } = await import('../../alerting/http/server.js');
  server = createServer((request, response) => {
    void handleWatchdogAlertingRequest(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  baseUrl = `http://127.0.0.1:${address.port}`;
}, 60_000);

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  delete process.env['JWT_SECRET'];
});

beforeEach(() => {
  store.document = null;
  vi.clearAllMocks();
});

describe('row-level flagging switch: who may touch it', () => {
  it.each([
    ['no token', undefined, 401],
    ['a forged admin token', token(UserRole.ADMIN, 'guessed'), 401],
    ['a signed-in user who is not an admin', token(UserRole.USER), 403],
  ])('refuses %s on read and on save', async (_label, bearer, status) => {
    expect((await read(bearer)).status).toBe(status);
    expect((await save('{"enabled":true}', bearer)).status).toBe(status);
    expect(store.document).toBeNull();
  });

  it('refuses a revoked session', async () => {
    sessions.lookupSessionState.mockResolvedValueOnce({
      revoked: true,
      passwordChangeSatisfied: false,
    });

    expect((await save('{"enabled":true}', token(UserRole.ADMIN))).status).toBe(401);
    expect(store.document).toBeNull();
  });

  it.each(['{"enabled":"true"}', '{"enabled":1}', '{}', 'null', 'not json'])(
    'refuses the body %s',
    async (body) => {
      expect((await save(body, token(UserRole.ADMIN))).status).toBe(400);
      expect(store.document).toBeNull();
    },
  );

  it('refuses an oversized body', async () => {
    const body = JSON.stringify({ enabled: true, padding: 'x'.repeat(10_000) });

    expect((await save(body, token(UserRole.ADMIN))).status).toBe(413);
    expect(store.document).toBeNull();
  });
});

describe('row-level flagging switch: it takes effect', () => {
  it('is off and unsaved at first, and reading creates nothing', async () => {
    const response = await read(token(UserRole.ADMIN));

    expect(await response.json()).toEqual({
      enabled: false,
      updatedAt: null,
      updatedByUserId: null,
    });
    expect(store.document).toBeNull();
  });

  it('reaches the Postgres watcher after an admin saves it, and again after turning it off', async () => {
    const { createRowLevelFlaggingReader } = await import('../../watchers/db-postgres/config.js');
    const { readSavedRowLevelFlagging } = await import('../services/row-level-flagging.service.js');
    let clock = 0;
    const asked = createRowLevelFlaggingReader(readSavedRowLevelFlagging, { now: () => clock });
    expect(await asked()).toBe(false);

    const saved = await save('{"enabled":true}', token(UserRole.ADMIN));
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ enabled: true, updatedByUserId: 'admin-1' });
    clock += 30_000;
    expect(await asked()).toBe(true);

    await save('{"enabled":false}', token(UserRole.ADMIN));
    clock += 30_000;
    expect(await asked()).toBe(false);
  });

  it('does not treat the untouched default of the settings document as a saved choice', async () => {
    const { readSavedRowLevelFlagging } = await import('../services/row-level-flagging.service.js');
    store.document = { rowLevelFlaggingEnabled: false, autoActionEnabled: false };

    expect(await readSavedRowLevelFlagging()).toBeNull();
  });
});
