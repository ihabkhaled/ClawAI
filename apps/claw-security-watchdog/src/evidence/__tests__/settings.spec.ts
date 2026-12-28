import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { SettingsStore, StoredSettingRow } from '@claw/shared-settings';
import { UserRole } from '@claw/shared-types';
import {
  TEST_JWT_SECRET,
  signTestAccessToken,
} from '../../alerting/http/__tests__/support/sign-test-token';
import { routeEvidenceSettings } from '../evidence-settings.routes';
import { createEvidenceLimitsReader } from '../evidence-limits';

function memoryStore(): SettingsStore {
  const rows = new Map<string, StoredSettingRow>();
  const store: SettingsStore = {
    list: async () => [...rows.values()],
    find: async (key) => rows.get(key) ?? null,
    history: async () => [],
    transaction: async (work) =>
      work({
        find: store.find,
        list: store.list,
        upsertWithVersion: async (input) => {
          const row = {
            key: input.key,
            value: input.value,
            version: input.expectedVersion + 1,
            updatedAt: new Date(),
            updatedBy: input.actor,
            defaultHash: input.defaultHash,
          };
          rows.set(input.key, row);
          return row;
        },
        delete: async (key) => rows.delete(key),
        appendHistory: async () => undefined,
      }),
  };
  return store;
}

describe('evidence settings', () => {
  let server: Server | null = null;
  afterEach(() => server?.close());

  async function serve(store: SettingsStore) {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
    const limits = createEvidenceLimitsReader(store);
    server = createServer((request, response) => {
      void routeEvidenceSettings(request, new URL(request.url ?? '/', 'http://w'), {
        store,
        limits,
        sessions: async () => ({ revoked: false, passwordChangeSatisfied: false }),
      })
        .then((result) => {
          response.statusCode = result?.statusCode ?? 404;
          response.end(JSON.stringify(result?.body ?? null));
        })
        .catch((error: { statusCode?: number }) => {
          response.statusCode = error.statusCode ?? 500;
          response.end();
        });
    });
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const call = (path: string, role: UserRole | null, method = 'GET', body?: unknown) =>
      fetch(`http://127.0.0.1:${String(port)}/api/admin/watchdog/tunable-settings${path}`, {
        method,
        headers:
          role === null
            ? {}
            : {
                authorization: `Bearer ${signTestAccessToken({ role, mustChangePassword: false })}`,
              },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    return { call, limits };
  }

  it('starts off with the planned caps', async () => {
    const { limits } = await serve(memoryStore());
    expect(await limits()).toMatchObject({
      enabled: false,
      delaySeconds: 60,
      windowSeconds: 60,
      maxRows: 100,
      maxKilobytes: 64,
      maxPerHour: 20,
    });
  });

  it('refuses anyone but an admin', async () => {
    const { call } = await serve(memoryStore());
    expect((await call('', null)).status).toBe(401);
    expect((await call('', UserRole.USER)).status).toBe(403);
  });

  it('saves a cap, applies it at once, refuses out of bounds and resets', async () => {
    const { call, limits } = await serve(memoryStore());
    const key = '/watchdog.evidence.maxRows';
    const put = (value: number, expectedVersion: number) =>
      call(key, UserRole.ADMIN, 'PUT', { value, expectedVersion, reason: 'tuning the cap' });
    expect((await put(50, 0)).status).toBe(200);
    expect((await limits()).maxRows).toBe(50);
    expect((await put(5_000, 1)).status).toBe(400);
    expect((await call(key, UserRole.ADMIN, 'DELETE', { reason: 'back' })).status).toBe(200);
    expect((await limits()).maxRows).toBe(100);
  });
});
