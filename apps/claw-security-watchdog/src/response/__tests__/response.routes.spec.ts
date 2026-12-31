import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { UserRole } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  signTestAccessToken,
  TEST_JWT_SECRET,
} from '../../alerting/http/__tests__/support/sign-test-token';
import { HttpError } from '../../alerting/http/http-error';
import { BlockService } from '../block-service';
import type { ResponseRuntime } from '../index';
import { routeResponse } from '../response.routes';
import {
  ACCESS_LOG,
  FakeAdminStore,
  FakeBlockStore,
  FakeSettingsStore,
  webEvent,
} from './support/fakes';

const bearer = (role: UserRole = UserRole.ADMIN): string =>
  `Bearer ${signTestAccessToken({ role })}`;

describe('auto-block routes', () => {
  let server: Server;
  let base: string;
  let store: FakeBlockStore;
  let settings: FakeSettingsStore;
  let clock: number;
  let revoked: boolean;
  let runtime: ResponseRuntime;
  let authDown: boolean;

  const call = async (
    method: string,
    path: string,
    body?: string,
    authorization: string | null = bearer(),
  ): Promise<{ status: number; body: Record<string, unknown> }> => {
    const response = await fetch(`${base}/api/admin/watchdog/${path}`, {
      method,
      headers: authorization === null ? {} : { authorization },
      ...(body === undefined ? {} : { body }),
    });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };

  beforeEach(async () => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
    revoked = false;
    authDown = false;
    clock = Date.now() - 10_000;
    store = new FakeBlockStore();
    settings = new FakeSettingsStore();
    const service = new BlockService({
      accessLogPaths: [ACCESS_LOG],
      store,
      settings,
      admins: new FakeAdminStore(),
      adminsKnown: () => true,
      crawlerRanges: async () => [],
      ownAddresses: async () => new Set(),
      publish: async () => {},
      blockAccounts: async () => ({
        blockedUserIds: ['u1'],
        accountIds: ['u1'],
        markedDevices: 1,
      }),
      unblockAccounts: async () => {
        if (authDown) throw new Error('auth-service down');
      },
      now: () => clock,
    });
    service.observe(webEvent());
    clock += 5_000;
    await service.tick();
    runtime = {
      service,
      store,
      settings,
      adminsKnown: () => true,
      blockerStatus: async () => ({
        state: 'ok',
        checkedAt: new Date().toISOString(),
        applied: ['11.22.33.44'],
        refused: [],
        ownAddresses: [],
      }),
    } as unknown as ResponseRuntime;
    server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      response.setHeader('content-type', 'application/json');
      void routeResponse(request, url, {
        runtime: () => runtime,
        sessions: async () => ({ revoked, passwordChangeSatisfied: false }),
      })
        .then((result) => {
          response.statusCode = result?.statusCode ?? 404;
          response.end(JSON.stringify(result?.body ?? {}));
        })
        .catch((error: unknown) => {
          response.statusCode = error instanceof HttpError ? error.statusCode : 500;
          response.end('{}');
        });
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(() => {
    server.close();
  });

  const ROUTES: readonly [string, string][] = [
    ['GET', 'response'],
    ['GET', 'response/blocks'],
    ['POST', 'response/settings'],
    ['POST', 'response/blocks/abc/unblock'],
    ['POST', 'response/blocks'],
  ];

  it.each(ROUTES)('%s %s refuses everyone but a live admin', async (method, path) => {
    expect((await call(method, path, undefined, null)).status).toBe(401);
    expect((await call(method, path, undefined, bearer(UserRole.USER))).status).toBe(403);
    revoked = true;
    expect((await call(method, path)).status).toBe(401);
    expect(store.active()).toHaveLength(1);
    expect(settings.value.enabled).toBe(true);
  });

  it('shows the switch, the limits and the helper state', async () => {
    const { body } = await call('GET', 'response');
    expect(body).toMatchObject({
      enabled: true,
      activeCount: 1,
      limits: { blockHours: 24, maxActive: 100, maxPerHour: 20, adminProtectionDays: 7 },
      blocker: { state: 'ok' },
    });
  });

  it('lists a block with its reason and whether the firewall has it, then unblocks it', async () => {
    const listed = await call('GET', 'response/blocks');
    const [block] = listed.body['active'] as Record<string, unknown>[];
    expect(block).toMatchObject({ address: '11.22.33.44', enforcement: 'applied' });
    const unblocked = await call('POST', `response/blocks/${String(block?.['id'])}/unblock`);
    expect(unblocked.body).toMatchObject({ status: 'lifted', endedByUserId: 'user-1' });
    const after = await call('GET', 'response/blocks');
    expect(after.body['active']).toEqual([]);
    expect(after.body['history']).toHaveLength(1);
    expect((await call('POST', `response/blocks/${String(block?.['id'])}/unblock`)).status).toBe(
      404,
    );
  });

  it('tells the page a block can be undone and until when its accounts stay blocked', async () => {
    const listed = await call('GET', 'response/blocks');
    const [block] = listed.body['active'] as Record<string, string>[];
    expect(block).toMatchObject({ canUnblock: true });
    const days =
      Date.parse(block?.['accountsBlockedUntil'] ?? '') - Date.parse(block?.['createdAt'] ?? '');
    expect(days).toBe(7 * 24 * 3_600_000);
    // Account ids are for the undo, not for the page.
    expect(JSON.stringify(listed.body)).not.toContain('u1');
    await call('POST', `response/blocks/${String(block?.['id'])}/unblock`);
    const after = await call('GET', 'response/blocks');
    expect((after.body['history'] as unknown[])[0]).toMatchObject({
      canUnblock: false,
      accountsBlockedUntil: null,
    });
  });

  it('answers 503 and keeps the block when the accounts cannot be freed', async () => {
    authDown = true;
    const id = store.active()[0]?.id ?? '';
    expect((await call('POST', `response/blocks/${id}/unblock`)).status).toBe(503);
    expect(store.active()).toHaveLength(1);
  });

  it('blocks by hand, and says why when it will not', async () => {
    const made = await call('POST', 'response/blocks', '{"address":"11.9.9.9","reason":"scanner"}');
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ address: '11.9.9.9', status: 'active' });
    const local = await call('POST', 'response/blocks', '{"address":"10.1.1.1","reason":"nope"}');
    expect(local.status).toBe(409);
    expect(store.active()).toHaveLength(2);
  });

  it.each([
    '{}',
    '{"address":"11.9.9.9"}',
    '{"address":"11.9.9.9","reason":"  "}',
    `{"address":"11.9.9.9","reason":"${'a'.repeat(201)}"}`,
  ])('refuses a bad block body %#', async (body) => {
    expect((await call('POST', 'response/blocks', body)).status).toBe(400);
    expect(store.active()).toHaveLength(1);
  });

  it('turns the switch off and records who did it', async () => {
    const { status, body } = await call('POST', 'response/settings', '{"enabled":false}');
    expect(status).toBe(200);
    expect(body).toMatchObject({ enabled: false, updatedByUserId: 'user-1' });
  });

  it.each([
    ['not json', 400],
    ['{"enabled":"false"}', 400],
    [`{"enabled":false,"x":"${'a'.repeat(10_000)}"}`, 413],
  ])('refuses a bad switch body', async (body, status) => {
    expect((await call('POST', 'response/settings', body)).status).toBe(status);
    expect(settings.value.enabled).toBe(true);
  });

  it('leaves other paths to other modules', async () => {
    expect((await call('GET', 'response/other')).status).toBe(404);
    expect((await call('POST', 'response/blocks/../../x/unblock')).status).toBe(404);
  });
});
