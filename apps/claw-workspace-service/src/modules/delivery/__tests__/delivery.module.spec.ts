import 'reflect-metadata';

import { Global, type INestApplication, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { RolesGuard } from '@claw/shared-auth';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { UserRole } from '@claw/shared-types';

import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { REDIS_CLIENT } from '../../../infrastructure/redis/constants/redis.constants';
import { RedisModule } from '../../../infrastructure/redis/redis.module';
import { InMemoryPrisma } from '../../tunable-settings/__tests__/support/in-memory-prisma.helper';
import { TokenRefreshManager } from '../../workspace/managers/token-refresh.manager';
import { WorkspaceConnectorRepository } from '../../workspace/repositories/workspace-connector.repository';
import { WorkspaceModule } from '../../workspace/workspace.module';
import { DeliveryModule } from '../delivery.module';

const SETTINGS = '/workspace/admin/tunable-settings';
const DRIVE = 'delivery.drive_enabled';

const connector = { id: 'c1', userId: 'user-1', name: 'My Drive', permissionLevel: 'WRITE' };
const redis = new Map<string, string>();
const uploads = vi.fn();

@Module({
  providers: [
    { provide: TokenRefreshManager, useValue: { getValidAccessToken: async () => 'token-value' } },
    {
      provide: WorkspaceConnectorRepository,
      useValue: { findUsableByUserAndProviders: async () => [connector] },
    },
  ],
  exports: [TokenRefreshManager, WorkspaceConnectorRepository],
})
class FakeWorkspaceModule {}

describe('DeliveryModule with its stored settings (a real Nest app)', () => {
  const prisma = new InMemoryPrisma();
  const publish = vi.fn(async () => {});
  const realFetch = globalThis.fetch;
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    @Global()
    @Module({
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: RabbitMQService, useValue: { publish } },
      ],
      exports: [PrismaService, RabbitMQService],
    })
    class FakeGlobalsModule {}

    const redisClient = {
      set: async (key: string, value: string) => redis.set(key, value),
      getdel: async (key: string) => {
        const value = redis.get(key) ?? null;
        redis.delete(key);
        return value;
      },
      del: async (key: string) => redis.delete(key),
      incr: async () => 1,
      expire: async () => 1,
      quit: async () => 'OK',
    };
    const compiled = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([]), FakeGlobalsModule, RedisModule, DeliveryModule],
      providers: [
        { provide: APP_FILTER, useClass: GlobalExceptionFilter },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    })
      // The real RedisModule: a client it does not export stops the service at boot.
      .overrideProvider(REDIS_CLIENT)
      .useValue(redisClient)
      .overrideModule(WorkspaceModule)
      .useModule(FakeWorkspaceModule)
      .compile();
    app = compiled.createNestApplication();
    // What AuthGuard does: the verified user is on the request.
    app.use(
      (
        request: { headers: Record<string, string>; user?: unknown },
        _response: unknown,
        next: () => void,
      ) => {
        const id = request.headers['x-user'] ?? 'user-1';
        const role = request.headers['x-role'] ?? UserRole.VIEWER;
        request.user = { id, email: `${id}@example.test`, role };
        next();
      },
    );
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
    vi.stubGlobal('fetch', async (target: string | URL, init?: RequestInit) => {
      const address = String(target);
      if (address.startsWith(url)) return realFetch(target, init);
      const file = { filename: 'report.pdf', mimeType: 'application/pdf' };
      if (address.includes('/metadata-internal/')) {
        return Response.json({
          ...file,
          id: 'file-1',
          userId: 'user-1',
          sizeBytes: 8,
          retentionExpiresAt: null,
          purpose: 'LIBRARY',
        });
      }
      if (address.includes('/content?')) {
        return Response.json({ ...file, content: Buffer.from('%PDF-1.7').toString('base64') });
      }
      if (address.includes('/internal/files/scan')) return Response.json({ clean: true });
      uploads(address);
      return Response.json({ id: 'drive-1', webViewLink: 'https://drive.google.com/file/d/1' });
    });
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app.close();
  });

  const send = async (
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<{ status: number; body: Record<string, unknown> }> => {
    const response = await fetch(`${url}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: text.startsWith('{') ? (JSON.parse(text) as Record<string, unknown>) : { text },
    };
  };
  const admin = { 'x-role': UserRole.ADMIN, 'x-user': 'admin-1' };
  const prepare = (extra: object = {}) =>
    send('POST', '/workspace/deliveries', { fileId: 'file-1', channel: 'DRIVE', ...extra });

  it('uploads nothing until the owner confirms, and then once', async () => {
    const asked = await prepare();
    expect(asked.status).toBe(201);
    expect(asked.body).toMatchObject({ requiresConfirmation: true, destination: 'My Drive' });
    expect(uploads).not.toHaveBeenCalled();
    const confirm = `/workspace/deliveries/${String(asked.body['deliveryId'])}/confirm`;

    expect((await send('POST', confirm)).status).toBe(400);
    expect((await send('POST', confirm, { confirm: false })).status).toBe(400);
    expect((await send('POST', confirm, { confirm: true }, { 'x-user': 'user-2' })).status).toBe(
      410,
    );
    expect(uploads).not.toHaveBeenCalled();

    const sent = await send('POST', confirm, { confirm: true });
    expect(sent).toMatchObject({ status: 200, body: { delivered: true } });
    expect((await send('POST', confirm, { confirm: true })).status).toBe(410);
    expect(uploads).toHaveBeenCalledTimes(1);
  });

  it('refuses a named recipient', async () => {
    expect((await prepare({ to: 'someone@else.test' })).status).toBe(400);
  });

  it('stops a delivery that was prepared before an admin switched the channel off', async () => {
    const asked = await prepare();
    const listed = await send('GET', SETTINGS, undefined, admin);
    expect(listed.body['scope']).toBe('delivery');
    expect(listed.body['items']).toHaveLength(9);

    const off = await send(
      'PUT',
      `${SETTINGS}/${DRIVE}`,
      { value: false, reason: 'incident', expectedVersion: 1 },
      admin,
    );
    expect(off.status).toBe(200);
    uploads.mockClear();
    const confirmed = await send(
      'POST',
      `/workspace/deliveries/${String(asked.body['deliveryId'])}/confirm`,
      { confirm: true },
    );
    expect(confirmed).toMatchObject({ status: 503, body: { code: 'ENGINE_UNAVAILABLE' } });
    expect((await prepare()).status).toBe(503);
    expect(uploads).not.toHaveBeenCalled();

    await send(
      'DELETE',
      `${SETTINGS}/${DRIVE}`,
      { reason: 'incident over', expectedVersion: off.body['version'] },
      admin,
    );
    expect((await prepare()).status).toBe(201);
  });

  it('names the limit in the refusal of a large file', async () => {
    await send(
      'PUT',
      `${SETTINGS}/delivery.drive_max_bytes`,
      { value: 1, reason: 'test the refusal', expectedVersion: 1 },
      admin,
    );
    expect(await prepare()).toMatchObject({
      status: 413,
      body: { code: 'LIMIT_EXCEEDED', limit: 0 },
    });
  });

  it('answers a value over the bound with the bounds, and closes the page to users', async () => {
    const path = `${SETTINGS}/delivery.max_per_hour`;
    const refused = await send(
      'PUT',
      path,
      { value: 501, reason: 'too much', expectedVersion: 1 },
      admin,
    );
    expect(refused).toMatchObject({ status: 400, body: { min: 1, max: 500 } });
    expect((await send('GET', SETTINGS)).status).toBe(403);
  });

  it('serves the settings series on the internal scrape', async () => {
    const { body } = await send('GET', '/metrics');
    expect(body['text']).toContain('claw_workspace_settings_loaded_rows');
  });
});

describe('WorkspaceModule', () => {
  it('exports what delivery needs', () => {
    expect(Reflect.getMetadata('exports', WorkspaceModule)).toEqual(
      expect.arrayContaining([TokenRefreshManager, WorkspaceConnectorRepository]),
    );
  });
});
