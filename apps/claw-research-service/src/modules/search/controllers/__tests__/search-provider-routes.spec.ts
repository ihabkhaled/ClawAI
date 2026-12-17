import {
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
  Logger,
  Module,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { RolesGuard } from '@claw/shared-auth';
import { ENTITLEMENTS_ADAPTER, PermissionGuard } from '@claw/shared-entitlements';
import { Permission } from '@claw/shared-types';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { GlobalExceptionFilter } from '../../../../app/filters/global-exception.filter';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { SearchAdapterFactory } from '../../adapters/search-adapter.factory';
import { OllamaConnectorKeyClient } from '../../clients/ollama-connector-key.client';
import { SearchProviderRepository } from '../../repositories/search-provider.repository';
import { SearchProviderTemplateRepository } from '../../repositories/search-provider-template.repository';
import { SearchProviderAuditService } from '../../services/search-provider-audit.service';
import { SearchProviderHealthService } from '../../services/search-provider-health.service';
import { SearchProviderLifecycleService } from '../../services/search-provider-lifecycle.service';
import { SearchProviderSeedService } from '../../services/search-provider-seed.service';
import { SearchProviderService } from '../../services/search-provider.service';
import { SearchProviderTemplateService } from '../../services/search-provider-template.service';
import {
  type FakeSearchPrisma,
  fakeSearchPrisma,
  TEST_ENCRYPTION_KEY,
} from '../../services/__tests__/support/fake-search-prisma';
import { SearchProviderAdminController } from '../search-provider-admin.controller';
import { SearchProviderController } from '../search-provider.controller';

/**
 * The provider routes through a real HTTP app: the roles guard, the permission guard, the pipes and the exception filter,
 * with the real services on an in-memory database. A refused request is proven to read and change nothing, and a key
 * sent to any route is proven to come back in no reply and to reach no log line.
 */

const KEY = 'fake-credential-1';
const KEY_TWO = 'fake-credential-2';
const adapter = { getEntitlements: vi.fn() };
const adapters = { getAdapter: vi.fn() };
let prisma: FakeSearchPrisma;
const logged: string[] = [];

class FakeUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      user?: { id: string; role: string };
    }>();
    const role = request.headers['authorization']?.slice('Bearer '.length);
    if (role !== undefined) {
      request.user = { id: 'admin-1', role };
    }
    return true;
  }
}

const holder: { prisma?: FakeSearchPrisma } = {};

@Module({
  controllers: [SearchProviderController, SearchProviderAdminController],
  providers: [
    { provide: PrismaService, useFactory: () => holder.prisma },
    SearchProviderRepository,
    SearchProviderTemplateRepository,
    SearchProviderAuditService,
    SearchProviderTemplateService,
    SearchProviderLifecycleService,
    SearchProviderSeedService,
    SearchProviderService,
    { provide: SearchAdapterFactory, useValue: adapters },
    { provide: OllamaConnectorKeyClient, useValue: { getCloudApiKey: vi.fn() } },
    { provide: SearchProviderHealthService, useValue: { reset: vi.fn() } },
    { provide: ENTITLEMENTS_ADAPTER, useValue: adapter },
    Reflector,
    { provide: APP_GUARD, useClass: FakeUserGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
  ],
})
class RoutesTestModule {}

const entitlements = (permissions: Permission[], isAdmin = false) => ({
  userId: 'admin-1',
  isAdmin,
  permissions,
  plan: null,
});

describe('search provider routes', () => {
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    process.env['ENCRYPTION_KEY'] = TEST_ENCRYPTION_KEY;
    holder.prisma = fakeSearchPrisma();
    prisma = holder.prisma;
    const moduleRef = await Test.createTestingModule({ imports: [RoutesTestModule] }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    Logger.overrideLogger({
      log: (message: unknown) => logged.push(String(message)),
      warn: (message: unknown) => logged.push(String(message)),
      error: (message: unknown) => logged.push(String(message)),
      debug: (message: unknown) => logged.push(String(message)),
      verbose: (message: unknown) => logged.push(String(message)),
    });
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
    await moduleRef.get(SearchProviderSeedService).seed();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    adapter.getEntitlements.mockResolvedValue(
      entitlements([Permission.ADMIN_SYSTEM_VIEW, Permission.RESEARCH_USE], true),
    );
  });

  const call = (method: string, path: string, role: string | null, body?: unknown) =>
    fetch(`${base}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(role === null ? {} : { authorization: `Bearer ${role}` }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  const idOf = (name: string): string =>
    String(prisma.providers.rows.find((row) => row['name'] === name)?.['id']);
  const templateIdOf = (slug: string): string =>
    String(prisma.templates.rows.find((row) => row['slug'] === slug)?.['id']);
  const snapshot = (): string => JSON.stringify([prisma.providers.rows, prisma.templates.rows]);

  /** Every admin route of the provider screen, with a body that would be valid for an admin. */
  const adminRoutes = (): Array<{ method: string; path: string; body?: unknown }> => [
    { method: 'GET', path: `/research/search-providers/${idOf('Mojeek')}` },
    {
      method: 'POST',
      path: '/research/search-providers',
      body: {
        kind: 'TAVILY',
        name: 'Tavily 2',
        baseUrl: 'https://api.tavily.com',
        secretConfig: { apiKey: KEY },
      },
    },
    {
      method: 'PATCH',
      path: `/research/search-providers/${idOf('Mojeek')}`,
      body: { priority: 3, secretConfig: { apiKey: KEY } },
    },
    { method: 'DELETE', path: `/research/search-providers/${idOf('Serpent Video')}` },
    { method: 'POST', path: `/research/search-providers/${idOf('Mojeek')}/test`, body: {} },
    { method: 'POST', path: `/research/search-providers/${idOf('Mojeek')}/try`, body: {} },
    { method: 'GET', path: '/research/search-provider-templates' },
    {
      method: 'POST',
      path: '/research/search-providers/from-template',
      body: { templateId: templateIdOf('serper'), name: 'Serper 2', apiKey: KEY },
    },
    {
      method: 'POST',
      path: '/research/search-providers/vendor-key',
      body: { vendor: 'serpent', apiKey: KEY },
    },
    {
      method: 'POST',
      path: `/research/search-providers/${idOf('Serpent Bing')}/duplicate`,
      body: { name: 'Bing 2' },
    },
    { method: 'GET', path: `/research/search-providers/${idOf('Serpent Bing')}/usage` },
    {
      method: 'POST',
      path: `/research/search-providers/${idOf('Serpent Bing')}/archive`,
      body: {},
    },
    {
      method: 'POST',
      path: `/research/search-providers/${idOf('Serpent Bing')}/clear-credit`,
      body: {},
    },
  ];

  it('refuses every admin route to a normal research user and changes nothing', async () => {
    adapter.getEntitlements.mockResolvedValue(entitlements([Permission.RESEARCH_USE]));
    const before = snapshot();

    for (const { method, path, body } of adminRoutes()) {
      const response = await call(method, path, 'USER', body);
      expect(response.status, `${method} ${path}`).toBe(403);
    }

    expect(snapshot()).toBe(before);
  });

  it('refuses every admin route when nobody is signed in', async () => {
    const before = snapshot();

    for (const { method, path, body } of adminRoutes()) {
      const response = await call(method, path, null, body);
      expect([401, 403], `${method} ${path}`).toContain(response.status);
    }

    expect(snapshot()).toBe(before);
  });

  it('the list gives a research user the reduced row, never config or key state; choices does the same', async () => {
    adapter.getEntitlements.mockResolvedValue(entitlements([Permission.RESEARCH_USE]));
    Object.assign(prisma.providers.rows.find((row) => row['name'] === 'Mojeek') ?? {}, {
      enabled: true,
      status: 'ACTIVE',
      encryptedSecret: 'sealed',
    });

    const list = await call('GET', '/research/search-providers', 'USER');
    const choices = await call('GET', '/research/search-providers/choices', 'USER');

    // The old list route still answers a research user, with the reduced row only.
    expect(list.status).toBe(200);
    expect(await list.clone().json()).toEqual(await choices.clone().json());
    const oldBody = (await list.json()) as Array<Record<string, unknown>>;
    expect(Object.keys(oldBody[0] ?? {}).sort()).toEqual(['enabled', 'id', 'kind', 'name']);
    expect(JSON.stringify(oldBody)).not.toMatch(
      /baseUrl|publicConfig|hasSecret|needsKey|status|sealed/,
    );
    expect(choices.status).toBe(200);
    const body = (await choices.json()) as Array<Record<string, unknown>>;
    expect(body).toEqual([
      expect.objectContaining({ name: 'Mojeek', kind: 'GENERIC_HTTP', enabled: true }),
    ]);
    expect(Object.keys(body[0] ?? {}).sort()).toEqual(['enabled', 'id', 'kind', 'name']);
    Object.assign(prisma.providers.rows.find((row) => row['name'] === 'Mojeek') ?? {}, {
      enabled: false,
      status: 'DISABLED',
      encryptedSecret: null,
    });
  });

  it('shows "needs key" for every seeded row to an admin and lists no archived row', async () => {
    const response = await call('GET', '/research/search-providers', 'ADMIN');
    const rows = (await response.json()) as Array<{
      name: string;
      needsKey: boolean;
      hasSecret: boolean;
      enabled: boolean;
    }>;

    expect(response.status).toBe(200);
    expect(rows.length).toBeGreaterThan(10);
    expect(rows.every((row) => row.needsKey && !row.hasSecret && !row.enabled)).toBe(true);
  });

  it('the admin flow works end to end, and no key comes back in any reply or reaches any log line', async () => {
    const replies: string[] = [];
    const send = async (method: string, path: string, body?: unknown): Promise<Response> => {
      const response = await call(method, path, 'ADMIN', body);
      replies.push(await response.clone().text());
      return response;
    };

    expect(
      (
        await send('POST', '/research/search-providers/from-template', {
          templateId: templateIdOf('serper'),
          name: 'Serper mine',
          apiKey: KEY,
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await send('POST', '/research/search-providers/vendor-key', {
          vendor: 'serpent',
          apiKey: KEY_TWO,
          enableDefaults: true,
        })
      ).status,
    ).toBe(200);
    const duplicate = await send(
      'POST',
      `/research/search-providers/${idOf('Serpent Google')}/duplicate`,
      { name: 'Serpent Google 2', engineId: 'yahoo' },
    );
    expect(duplicate.status).toBe(201);
    expect(
      (
        await send('PATCH', `/research/search-providers/${idOf('Mojeek')}`, {
          priority: 4,
          secretConfig: { apiKey: KEY },
        })
      ).status,
    ).toBe(200);
    expect((await send('GET', '/research/search-providers', undefined)).status).toBe(200);
    expect((await send('GET', `/research/search-providers/${idOf('Serpent Google')}`)).status).toBe(
      200,
    );
    expect(
      (await send('GET', `/research/search-providers/${idOf('Serpent Google')}/usage`)).status,
    ).toBe(200);
    expect(
      (
        await send(
          'POST',
          `/research/search-providers/${idOf('Serpent Google 2')}/clear-credit`,
          {},
        )
      ).status,
    ).toBe(200);
    expect(
      (await send('DELETE', `/research/search-providers/${idOf('Serpent Google 2')}`)).status,
    ).toBe(204);
    expect(
      (await send('POST', `/research/search-providers/${idOf('Serpent Video')}/archive`, {}))
        .status,
    ).toBe(200);
    // Failures: a name that is taken, a bad body, an unknown vendor.
    expect(
      (
        await send('POST', '/research/search-providers/from-template', {
          templateId: templateIdOf('serper'),
          name: 'Serper mine',
          apiKey: KEY,
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await send('POST', '/research/search-providers/from-template', {
          templateId: templateIdOf('serper'),
          name: 'x',
          apiKey: KEY,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await send('POST', '/research/search-providers/vendor-key', {
          vendor: 'Bad Vendor!',
          apiKey: KEY,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await send('POST', '/research/search-providers/vendor-key', {
          vendor: 'nobody',
          apiKey: KEY,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await send('POST', '/research/search-providers/vendor-key', {
          vendor: 'serpent',
          apiKey: KEY,
          extra: 1,
        })
      ).status,
    ).toBe(400);

    for (const text of replies) {
      expect(text).not.toContain(KEY);
      expect(text).not.toContain(KEY_TWO);
      expect(text).not.toContain('encryptedSecret');
    }
    for (const line of logged) {
      expect(line).not.toContain(KEY);
      expect(line).not.toContain(KEY_TWO);
    }
    // The audit lines exist, and name who did what to which row.
    expect(
      logged.some(
        (line) => line.includes('search_provider.vendor_key_set') && line.includes('"rows":18'),
      ),
    ).toBe(true);
    expect(logged.some((line) => line.includes('search_provider.archived'))).toBe(true);
  });

  it('DELETE archives: the row is gone from the list, its history and name are kept apart, and the name can be made again', async () => {
    const id = idOf('Serpent Yahoo');

    expect((await call('DELETE', `/research/search-providers/${id}`, 'ADMIN')).status).toBe(204);

    const stored = prisma.providers.rows.find((row) => row['id'] === id);
    expect(stored?.['archivedAt']).toBeInstanceOf(Date);
    const list = (await (
      await call('GET', '/research/search-providers', 'ADMIN')
    ).json()) as Array<{ id: string }>;
    expect(list.map((row) => row.id)).not.toContain(id);
    expect((await call('GET', `/research/search-providers/${id}`, 'ADMIN')).status).toBe(404);
    const again = await call('POST', '/research/search-providers/from-template', 'ADMIN', {
      templateId: templateIdOf('serpent-web'),
      name: 'Serpent Yahoo',
      engineId: 'yahoo',
    });
    expect(again.status).toBe(201);
  });

  it('renaming a provider onto a name another row holds answers 409 and changes nothing', async () => {
    const id = idOf('Mojeek');

    const response = await call('PATCH', `/research/search-providers/${id}`, 'ADMIN', {
      name: 'Serpent Bing',
    });

    expect(response.status).toBe(409);
    expect(prisma.providers.rows.find((row) => row['id'] === id)?.['name']).toBe('Mojeek');
    expect(
      (await call('PATCH', `/research/search-providers/${id}`, 'ADMIN', { name: 'Mojeek' })).status,
    ).toBe(200);
  });
});
