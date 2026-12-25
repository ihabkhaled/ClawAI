import 'reflect-metadata';

import { Global, type INestApplication, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { RolesGuard } from '@claw/shared-auth';
import { EntitlementsModule } from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { UserRole } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { LIVE_REDIS_CLIENT } from '../../../infrastructure/redis/constants/redis.constants';
import { HIGHLIGHT_POLICY_PORT } from '../../highlights/contracts/constants/highlight-tokens.constants';
import { LivePolicyService } from '../../policy/services/live-policy.service';
import { InMemoryPrisma } from '../../tunable-settings/__tests__/support/in-memory-prisma.helper';

const TOKEN = 'x'.repeat(32);
const SETTINGS = '/live/admin/tunable-settings';
const ENABLED = 'platform-media.enabled';
/** Off the registry: with the switch on it is refused as a link, before any request leaves. */
const DELIVERY = {
  userId: 'user-1',
  url: 'https://example.com/not-a-platform',
  format: 'mp3',
  rightsConfirmed: true,
};

describe('PlatformMediaModule with its stored settings (a real Nest app)', () => {
  const prisma = new InMemoryPrisma();
  const publish = vi.fn(async () => {});
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    vi.stubEnv('JWT_SECRET', 'j'.repeat(32));
    vi.stubEnv('LIVE_DATABASE_URL', 'postgresql://localhost:5432/claw_live');
    vi.stubEnv('REDIS_URL', 'redis://localhost:6379');
    vi.stubEnv('AUTH_SERVICE_URL', 'https://auth-service:4001');
    vi.stubEnv('CHAT_SERVICE_URL', 'https://chat-service:4002');
    vi.stubEnv('CONNECTOR_SERVICE_URL', 'https://connector-service:4003');
    vi.stubEnv('FILE_SERVICE_URL', 'https://file-service:4005');
    vi.stubEnv('FILE_GENERATION_SERVICE_URL', 'https://file-generation-service:4013');
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', TOKEN);

    @Global()
    @Module({
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: RabbitMQService, useValue: { publish } },
        { provide: LivePolicyService, useValue: { active: async () => ({ config: {} }) } },
        { provide: LIVE_REDIS_CLIENT, useValue: {} },
        { provide: HIGHLIGHT_POLICY_PORT, useValue: {} },
      ],
      exports: [
        PrismaService,
        RabbitMQService,
        LivePolicyService,
        LIVE_REDIS_CLIENT,
        HIGHLIGHT_POLICY_PORT,
      ],
    })
    class FakeGlobalsModule {}

    const { PlatformMediaModule } = await import('../platform-media.module');
    const compiled = await Test.createTestingModule({
      imports: [
        EntitlementsModule.forRoot({
          authServiceUrl: 'https://auth-service:4001',
          interServiceToken: TOKEN,
        }),
        FakeGlobalsModule,
        PlatformMediaModule,
      ],
      providers: [{ provide: APP_GUARD, useClass: RolesGuard }],
    }).compile();
    app = compiled.createNestApplication();
    app.use(
      (
        request: { headers: Record<string, string>; user?: unknown },
        _response: unknown,
        next: () => void,
      ) => {
        request.user = { id: 'admin-1', role: request.headers['x-role'] ?? UserRole.ADMIN };
        next();
      },
    );
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
    vi.unstubAllEnvs();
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
  const deliver = (headers = { authorization: `Service ${TOKEN}` }) =>
    send('POST', '/internal/platform-media/deliver', DELIVERY, headers);

  it('seeds the switch ON and lists its twelve settings and the four of the cost records', async () => {
    expect(prisma.settings.get(ENABLED)?.value).toBe('true');
    const { status, body } = await send('GET', SETTINGS);
    expect(status).toBe(200);
    expect(body['scope']).toBe('platform-media');
    expect(body['items']).toHaveLength(16);
  });

  it('refuses a caller without the service token', async () => {
    expect((await deliver({ authorization: 'Bearer nope' })).status).toBe(401);
  });

  it('turns the feature off and on again for the next request, and audits it', async () => {
    expect((await deliver()).body).toMatchObject({ ok: false, code: 'UNSUPPORTED_LINK' });
    const version = prisma.settings.get(ENABLED)?.version;
    const off = await send('PUT', `${SETTINGS}/${ENABLED}`, {
      value: false,
      reason: 'platform asked us to stop',
      expectedVersion: version,
    });
    expect(off.status).toBe(200);
    expect((await deliver()).body).toMatchObject({ ok: false, code: 'DISABLED' });
    expect(publish).toHaveBeenCalled();

    const on = await send('PUT', `${SETTINGS}/${ENABLED}`, {
      value: true,
      reason: 'back on',
      expectedVersion: off.body['version'],
    });
    expect(on.status).toBe(200);
    expect((await deliver()).body).toMatchObject({ code: 'UNSUPPORTED_LINK' });
  });

  it('answers a value over the bound with the bounds and keeps the old one', async () => {
    const key = 'platform-media.maxVideoSeconds';
    const { status, body } = await send('PUT', `${SETTINGS}/${key}`, {
      value: 1801,
      reason: 'too much',
      expectedVersion: 1,
    });
    expect(status).toBe(400);
    expect(body).toMatchObject({ min: 5, max: 1800 });
    expect(prisma.settings.get(key)?.value).toBe('60');
  });

  it('answers a stale page with 409 and the current version', async () => {
    const { status, body } = await send('PUT', `${SETTINGS}/platform-media.concurrency`, {
      value: 2,
      reason: 'stale page',
      expectedVersion: 9,
    });
    expect(status).toBe(409);
    expect(body).toMatchObject({ currentVersion: 1 });
  });

  it('is closed to everyone but an admin', async () => {
    const { status } = await send('GET', SETTINGS, undefined, { 'x-role': UserRole.VIEWER });
    expect(status).toBe(403);
  });

  it('serves the settings series on the internal scrape', async () => {
    const { body } = await send('GET', '/metrics');
    expect(body['text']).toContain('claw_live_settings_loaded_rows');
  });
});
