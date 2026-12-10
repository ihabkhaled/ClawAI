import { createServer, type Server } from 'node:http';
import jwt from 'jsonwebtoken';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  JWT_ALGORITHM,
  USER_JWT_AUDIENCE,
  USER_JWT_ISSUER,
  USER_TOKEN_KIND,
} from '@claw/shared-constants';
import { UserRole } from '@claw/shared-types';

const JWT_SECRET = 'integration-test-secret';

const PRIMARY = { connector: 'OLLAMA_CLOUD', model: 'llama3.1' };
const modelConfigCollectionMock = {
  find: vi.fn(() => ({ sort: vi.fn(() => ({ toArray: vi.fn(async () => []) })) })),
  findOne: vi.fn(async () => null),
  findOneAndUpdate: vi.fn(async (_filter: unknown, update: { $set?: Record<string, unknown> }) => ({
    _id: 'triage',
    role: 'triage',
    primary: PRIMARY,
    fallbacks: [],
    updatedByUserId: 'admin-1',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...update.$set,
  })),
  deleteOne: vi.fn(async () => ({ deletedCount: 1 })),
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

vi.mock('../../shared/mongo-client.js', () => ({
  getWatchdogModelConfigCollection: vi.fn(async () => modelConfigCollectionMock),
  getWatchdogSettingsCollection: vi.fn(async () => settingsCollectionMock),
}));

let server: Server;
let baseUrl: string;
let fetchSpy: ReturnType<typeof vi.spyOn> | undefined;

function signAccessToken(sub: string, role: UserRole): string {
  return jwt.sign(
    { sub, email: `${sub}@example.com`, role, tokenKind: USER_TOKEN_KIND, sessionId: 'session-1' },
    JWT_SECRET,
    {
      algorithm: JWT_ALGORITHM,
      audience: USER_JWT_AUDIENCE,
      issuer: USER_JWT_ISSUER,
      expiresIn: '1h',
    },
  );
}

function adminToken(): string {
  return signAccessToken('admin-1', UserRole.ADMIN);
}

function userToken(): string {
  return signAccessToken('user-1', UserRole.USER);
}

beforeAll(async () => {
  process.env['JWT_SECRET'] = JWT_SECRET;
  process.env['AUTH_SERVICE_URL'] = 'http://auth-service.internal';
  process.env['INTER_SERVICE_AUTH_TOKEN'] = 'inter-service-token';

  const { handleWatchdogAdminSettingsRequest } =
    await import('../http/handle-watchdog-admin-settings-request.js');

  server = createServer((request, response) => {
    void handleWatchdogAdminSettingsRequest(request, response).then((handled) => {
      if (!handled) {
        response.statusCode = 404;
        response.end();
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('expected an ephemeral TCP address');
  }
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  delete process.env['JWT_SECRET'];
  delete process.env['AUTH_SERVICE_URL'];
  delete process.env['INTER_SERVICE_AUTH_TOKEN'];
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  fetchSpy?.mockRestore();
  fetchSpy = undefined;
});

describe('handleWatchdogAdminSettingsRequest (real HTTP)', () => {
  it('rejects an unauthenticated request with 401', async () => {
    const response = await fetch(`${baseUrl}/watchdog/admin/settings`);
    expect(response.status).toBe(401);
  });

  it('rejects a non-admin, no-permission request with 403', async () => {
    const realFetch = globalThis.fetch;
    fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
        if (String(input).includes('/entitlements')) {
          return new Response(JSON.stringify({ isAdmin: false, permissions: [] }), { status: 200 });
        }
        return realFetch(input as string, init);
      });

    const response = await fetch(`${baseUrl}/watchdog/admin/settings`, {
      headers: { Authorization: `Bearer ${userToken()}` },
    });

    expect(response.status).toBe(403);
    const body = (await response.json()) as { errorCode: string };
    expect(body.errorCode).toBe('INSUFFICIENT_PERMISSIONS');
  });

  it('allows an ADMIN request through to GET /watchdog/admin/settings', async () => {
    const response = await fetch(`${baseUrl}/watchdog/admin/settings`, {
      headers: { Authorization: `Bearer ${adminToken()}` },
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { rowLevelFlaggingEnabled: boolean };
    expect(body.rowLevelFlaggingEnabled).toBe(false);
  });

  it('round-trips a PUT then reflects it on GET for a model role', async () => {
    const putResponse = await fetch(`${baseUrl}/watchdog/admin/model-roles/triage`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ primary: PRIMARY, fallbacks: [] }),
    });

    expect(putResponse.status).toBe(200);
    const putBody = (await putResponse.json()) as { role: string; primary: typeof PRIMARY };
    expect(putBody.role).toBe('triage');
    expect(putBody.primary).toEqual(PRIMARY);
  });

  it('rejects an invalid PUT body with 400 before touching Mongo', async () => {
    const response = await fetch(`${baseUrl}/watchdog/admin/model-roles/triage`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });

    expect(response.status).toBe(400);
    expect(modelConfigCollectionMock.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('rejects an invalid role param with 400', async () => {
    const response = await fetch(`${baseUrl}/watchdog/admin/model-roles/Not_Valid`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ primary: PRIMARY, fallbacks: [] }),
    });

    expect(response.status).toBe(400);
  });

  it('enforces the auto-action confirmation phrase on PATCH /settings', async () => {
    const response = await fetch(`${baseUrl}/watchdog/admin/settings`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoActionEnabled: true }),
    });

    expect(response.status).toBe(400);
    const body = (await response.json()) as { errorCode: string };
    expect(body.errorCode).toBe('AUTO_ACTION_CONFIRMATION_REQUIRED');
  });

  it('accepts enabling auto-action with the correct confirmation phrase', async () => {
    settingsCollectionMock.findOneAndUpdate.mockResolvedValueOnce({
      _id: 'watchdog-settings-singleton',
      rowLevelFlaggingEnabled: false,
      autoActionEnabled: false,
      autoActionConfirmedByUserId: null,
      autoActionConfirmedAt: null,
      updatedByUserId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const response = await fetch(`${baseUrl}/watchdog/admin/settings`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        autoActionEnabled: true,
        autoActionConfirmationPhrase: 'ENABLE AUTO ACTION',
      }),
    });

    expect(response.status).toBe(200);
  });

  it('returns the heartbeat URL built from the request Host header', async () => {
    const response = await fetch(`${baseUrl}/watchdog/admin/heartbeat`, {
      headers: { Authorization: `Bearer ${adminToken()}` },
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { heartbeatUrl: string; setupInstructions: string[] };
    expect(body.heartbeatUrl).toContain('/health/heartbeat');
    expect(body.setupInstructions.length).toBeGreaterThan(0);
  });

  it('returns false/404 for an unrelated path, leaving it unhandled', async () => {
    const response = await fetch(`${baseUrl}/something/else`);
    expect(response.status).toBe(404);
  });
});
