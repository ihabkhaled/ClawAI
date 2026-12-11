import { createServer, request as httpRequest, type Server } from 'node:http';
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
 * Proves the three subsystems this server mounts (self-protection's heartbeat, alerting's admin
 * routes, admin-settings' admin routes) are reachable TOGETHER through one real `node:http`
 * server, not only unit-tested in isolation against their own route handlers. Each subsystem's
 * own Mongo access is faked, same approach
 * `admin-settings/__tests__/handle-watchdog-admin-settings-request.spec.ts` uses for its own
 * real-HTTP test.
 */

const JWT_SECRET = 'http-server-integration-secret';

// An empty chain, as `MongoChainLedger` reads it.
const logChainCollectionMock = {
  createIndex: vi.fn(async () => 'seq_1'),
  findOne: vi.fn(async () => null),
  find: vi.fn(() => ({ toArray: vi.fn(async () => []) })),
};
const chainMarksCollectionMock = { findOne: vi.fn(async () => null) };
const eventsCollectionMock = {
  insertMany: vi.fn(async () => {
    /* no-op: nothing reads the fake inserted-event result in this test */
  }),
  insertOne: vi.fn(async () => {
    /* no-op: nothing reads the fake inserted-event result in this test */
  }),
};
const settingsCollectionMock = {
  findOneAndUpdate: vi.fn(async (_filter: unknown, update: { $set?: Record<string, unknown> }) => ({
    _id: 'watchdog-settings-singleton',
    rowLevelFlaggingEnabled: false,
    autoActionEnabled: false,
    autoActionConfirmedByUserId: null,
    autoActionConfirmedAt: null,
    updatedByUserId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...update.$set,
  })),
};

const sessionStateMock = vi.hoisted(() => ({
  lookupSessionState: vi.fn(async () => ({ revoked: false, passwordChangeSatisfied: false })),
}));
vi.mock('../../alerting/http/session-state-lookup.js', () => sessionStateMock);

vi.mock('../../shared/mongo-client.js', () => ({
  getWatchdogLogChainCollection: vi.fn(async () => logChainCollectionMock),
  getWatchdogEventsCollection: vi.fn(async () => eventsCollectionMock),
  getWatchdogSettingsCollection: vi.fn(async () => settingsCollectionMock),
  getDatabase: vi.fn(async () => ({ collection: () => chainMarksCollectionMock })),
}));

let server: Server;
let baseUrl: string;

function adminToken(): string {
  return jwt.sign(
    {
      sub: 'admin-1',
      email: 'admin-1@example.com',
      role: UserRole.ADMIN,
      tokenKind: USER_TOKEN_KIND,
      sessionId: 'session-1',
    },
    JWT_SECRET,
    {
      algorithm: JWT_ALGORITHM,
      audience: USER_JWT_AUDIENCE,
      issuer: USER_JWT_ISSUER,
      expiresIn: '1h',
    },
  );
}

beforeAll(async () => {
  process.env['JWT_SECRET'] = JWT_SECRET;
  process.env['AUTH_SERVICE_URL'] = 'http://auth-service.internal';
  process.env['INTER_SERVICE_AUTH_TOKEN'] = 'inter-service-token';

  const { createWatchdogHttpRequestListener } = await import('../server.js');

  server = createServer(createWatchdogHttpRequestListener());
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('expected an ephemeral TCP address');
  }
  baseUrl = `http://127.0.0.1:${address.port}`;
  // The first import compiles the whole service: over 10s on a busy machine.
}, 60_000);

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  delete process.env['JWT_SECRET'];
  delete process.env['AUTH_SERVICE_URL'];
  delete process.env['INTER_SERVICE_AUTH_TOKEN'];
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('the combined watchdog HTTP server', () => {
  it('serves GET /health/heartbeat end to end (self-protection)', async () => {
    const response = await fetch(`${baseUrl}/health/heartbeat`);

    // No watcher ever heartbeats in this test process, so this is expected to report unhealthy
    // (503) rather than healthy (200) — the point here is that the request reached the real
    // self-protection health computation and got a well-formed answer back, not a 404.
    expect([200, 503]).toContain(response.status);
    const body = (await response.json()) as {
      healthy: boolean;
      watchers: unknown[];
      chain: unknown;
    };
    expect(typeof body.healthy).toBe('boolean');
    expect(Array.isArray(body.watchers)).toBe(true);
    expect(body.chain).toBeDefined();
  });

  it('reads the process singleton registry, so a real heartbeat reaches /health/heartbeat', async () => {
    const { reportWatcherActive, loadSelfProtectionConfig } =
      await import('../../self-protection/index.js');
    for (const name of loadSelfProtectionConfig().expectedWatchers) {
      reportWatcherActive(name);
    }
    const response = await fetch(`${baseUrl}/health/heartbeat`);
    const body = (await response.json()) as { watchers: { silenced: boolean }[] };
    expect(body.watchers.length).toBeGreaterThan(0);
    expect(body.watchers.every((w) => !w.silenced)).toBe(true);
  });

  it('answers the public check with ok or not ok and nothing else', async () => {
    const response = await fetch(`${baseUrl}/health/public-check`, {
      headers: { 'x-real-ip': '8.8.4.4' },
    });

    expect([200, 503]).toContain(response.status);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = (await response.json()) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(['ok']);
    expect(typeof body['ok']).toBe('boolean');
  });

  it('limits the public check per real address, so one flood does not blind the others', async () => {
    const ask = (address: string): Promise<Response> =>
      fetch(`${baseUrl}/health/public-check`, { headers: { 'x-real-ip': address } });
    let last = await ask('9.9.9.9');
    for (let index = 0; index < 35; index += 1) {
      last = await ask('9.9.9.9');
    }
    expect(last.status).toBe(429);
    expect(await last.json()).toEqual({ ok: false });
    expect((await ask('9.9.9.10')).status).not.toBe(429);
  });

  it('bans an address that keeps sending forged tokens, but never the admin behind it', async () => {
    const forged = jwt.sign({ sub: 'x', role: UserRole.ADMIN }, 'not-the-secret');
    const send = (token: string, address: string): Promise<Response> =>
      fetch(`${baseUrl}/api/admin/watchdog/heartbeats`, {
        headers: { Authorization: `Bearer ${token}`, 'x-real-ip': address },
      });

    for (let index = 0; index < 5; index += 1) {
      expect((await send(forged, '45.45.45.45')).status).toBe(401);
    }
    const banned = await send(forged, '45.45.45.45');
    expect(banned.status).toBe(429);
    expect(banned.headers.get('retry-after')).not.toBeNull();
    expect(((await banned.json()) as { errorCode: string }).errorCode).toBe('TEMPORARILY_BANNED');
    // The same address with the real admin's token still gets through the gate.
    sessionStateMock.lookupSessionState.mockResolvedValueOnce({
      revoked: true,
      passwordChangeSatisfied: false,
    });
    expect((await send(adminToken(), '45.45.45.45')).status).toBe(401);
    // And another address was never affected.
    expect((await send(forged, '45.45.45.46')).status).toBe(401);
    // The settings surface is behind the same gate.
    const settings = await fetch(`${baseUrl}/watchdog/admin/settings`, {
      headers: { 'x-real-ip': '45.45.45.45' },
    });
    expect(settings.status).toBe(429);
  });

  it('answers GET /api/v1/health with 200 and no data, even while every watcher is silent', async () => {
    const response = await fetch(`${baseUrl}/api/v1/health`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok', service: 'security-watchdog' });
  });

  it('serves GET /api/admin/watchdog/alerts end to end (alerting)', async () => {
    const unauthenticated = await fetch(`${baseUrl}/api/admin/watchdog/alerts`);
    expect(unauthenticated.status).toBe(401);
    const body = (await unauthenticated.json()) as { errorCode: string };
    expect(body.errorCode).toBe('UNAUTHORIZED');
  });

  it.each([
    ['GET', '/api/admin/watchdog/alerts'],
    ['POST', '/api/admin/watchdog/alerts/abc/ack'],
    ['GET', '/api/admin/watchdog/heartbeats'],
    ['GET', '/api/admin/watchdog/actions'],
  ])('refuses a revoked session with 401 on %s %s', async (method, path) => {
    sessionStateMock.lookupSessionState.mockResolvedValueOnce({
      revoked: true,
      passwordChangeSatisfied: false,
    });
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { Authorization: `Bearer ${adminToken()}` },
    });
    expect(response.status).toBe(401);
    expect(((await response.json()) as { errorCode: string }).errorCode).toBe('SESSION_REVOKED');
  });

  it('refuses with 503 when the session cannot be checked', async () => {
    const { HttpError } = await import('../../alerting/http/http-error.js');
    sessionStateMock.lookupSessionState.mockRejectedValueOnce(
      new HttpError(503, 'SESSION_CHECK_UNAVAILABLE', 'down'),
    );
    const response = await fetch(`${baseUrl}/api/admin/watchdog/heartbeats`, {
      headers: { Authorization: `Bearer ${adminToken()}` },
    });
    expect(response.status).toBe(503);
  });

  it('serves GET /watchdog/admin/settings end to end (admin-settings)', async () => {
    const response = await fetch(`${baseUrl}/watchdog/admin/settings`, {
      headers: { Authorization: `Bearer ${adminToken()}` },
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { rowLevelFlaggingEnabled: boolean };
    expect(body.rowLevelFlaggingEnabled).toBe(false);
  });

  it.each([
    '/api/admin/watchdog/../../health/heartbeat',
    '/api/admin/watchdog/%2e%2e/%2e%2e/health/heartbeat',
    '/api/admin/watchdog/..%2fhealth/heartbeat',
    '/api/admin/watchdog/..%5cwatchdog/admin/settings',
    '/api/admin/watchdog/\\..\\health/heartbeat',
  ])('refuses a path that climbs out of its prefix: %s', async (rawPath) => {
    // fetch() would normalise the dots away on the client; send the raw path as nginx could.
    const status = await new Promise<number>((resolve, reject) => {
      const url = new URL(baseUrl);
      const req = httpRequest(
        { host: url.hostname, port: url.port, path: rawPath, method: 'GET' },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on('error', reject);
      req.end();
    });
    expect(status).toBe(404);
  });

  it('answers 404 for a path none of the three mounted surfaces own', async () => {
    const response = await fetch(`${baseUrl}/something/else`);
    expect(response.status).toBe(404);
    const body = (await response.json()) as { errorCode: string };
    expect(body.errorCode).toBe('NOT_FOUND');
  });

  it.each(['//[', '//a:b', 'http://[', '//%'])(
    'answers 400 to the unparseable request target %s instead of leaving it open',
    async (target) => {
      const { port } = new URL(baseUrl);
      const status = await new Promise<number>((resolve, reject) => {
        const request = httpRequest(
          { host: '127.0.0.1', port, path: target, timeout: 2000 },
          (response) => {
            response.resume();
            resolve(response.statusCode ?? 0);
          },
        );
        request.on('timeout', () => request.destroy(new Error('no answer')));
        request.on('error', reject);
        request.end();
      });
      expect(status).toBe(400);
    },
  );

  it('throttles the heartbeat by socket address, so a new X-Forwarded-For does not reset it', async () => {
    const statuses: number[] = [];
    for (let index = 0; index < 35; index += 1) {
      const response = await fetch(`${baseUrl}/health/heartbeat`, {
        headers: { 'x-forwarded-for': `192.0.2.${index}` },
      });
      statuses.push(response.status);
    }
    expect(statuses.at(-1)).toBe(429);
  });
});
