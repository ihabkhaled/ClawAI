import { InMemorySettingsDatabase } from '@claw/shared-settings-nest/testing';
import {
  type DynamicModule,
  Global,
  type INestApplication,
  Module,
  type Type,
} from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { vi } from 'vitest';
import {
  ENTITLEMENTS_ADAPTER,
  PermissionGuard,
  REQUIRE_PERMISSIONS_KEY,
} from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { CachedSettingsReader } from '@claw/shared-settings';
import { Permission } from '@claw/shared-types';

import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { ROLES_KEY } from '../../../app/decorators/roles.decorator';
import { RolesGuard } from '../../../app/guards/roles.guard';
import { UserRole } from '../../../common/enums';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { FILE_GENERATION_SETTINGS } from '../../file-generation/constants/file-generation.settings';
import { MetricsModule } from '../../metrics/metrics.module';
import { fileGenerationHostRegistry } from '../settings/file-generation-host.settings';
import { FileGenerationTunableSettingsModule } from '../tunable-settings.module';

const BASE = 'file-generations/admin/tunable-settings';
const KEY = 'filegen.maxConcurrentJobs';

type Booted = {
  app: INestApplication;
  url: string;
  prisma: InMemorySettingsDatabase;
  publish: ReturnType<typeof vi.fn>;
};

/** `permissions`: what auth-service says the caller holds; then only the permissions decide. */
async function boot(permissions?: readonly Permission[]): Promise<Booted> {
  const prisma = new InMemorySettingsDatabase();
  const publish = vi.fn();
  const getEntitlements = async (): Promise<object> => ({ isAdmin: false, permissions });

  @Global()
  @Module({
    providers: [
      { provide: PrismaService, useValue: prisma },
      { provide: RabbitMQService, useValue: { publish } },
      { provide: ENTITLEMENTS_ADAPTER, useValue: { getEntitlements } },
      PermissionGuard,
    ],
    exports: [PrismaService, RabbitMQService, ENTITLEMENTS_ADAPTER, PermissionGuard],
  })
  class ServiceInfrastructureModule {}

  const moduleRef = await Test.createTestingModule({
    imports: [ServiceInfrastructureModule, MetricsModule, FileGenerationTunableSettingsModule],
    providers: [
      { provide: APP_FILTER, useClass: GlobalExceptionFilter },
      ...(permissions === undefined ? [{ provide: APP_GUARD, useClass: RolesGuard }] : []),
    ],
  }).compile();
  const app = moduleRef.createNestApplication();
  // What the service's AuthGuard does: the verified user is on the request.
  app.use(
    (
      request: { headers: Record<string, string>; user?: unknown },
      _response: unknown,
      next: () => void,
    ) => {
      request.user = {
        id: request.headers['x-user'] ?? 'admin-1',
        email: 'admin@example.test',
        role: request.headers['x-role'] ?? UserRole.ADMIN,
      };
      next();
    },
  );
  await app.init();
  await app.listen(0, '127.0.0.1');
  return { app, url: await app.getUrl(), prisma, publish };
}

async function call(
  booted: Booted,
  method: string,
  path: string,
  options: { body?: unknown; role?: string } = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${booted.url}/${BASE}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(options.role === undefined ? {} : { 'x-role': options.role }),
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe('FileGenerationTunableSettingsModule (a real Nest app over an in-memory database)', () => {
  let booted: Booted;

  beforeEach(async () => {
    booted = await boot();
  });

  afterEach(async () => {
    await booted.app.close();
  });

  it('seeds every hosted default on boot and serves it from the reader', () => {
    expect([...booted.prisma.settings.keys()].sort()).toEqual(
      fileGenerationHostRegistry.definitions.map(({ key }) => key).sort(),
    );
    expect(booted.prisma.settings.get(KEY)?.value).toBe('2');
    expect(
      booted.app.get(CachedSettingsReader).get(FILE_GENERATION_SETTINGS.maxConcurrentJobs),
    ).toBe(2);
  });

  it('serves the settings series on the public metrics scrape', async () => {
    const response = await fetch(`${booted.url}/metrics`);

    expect(response.status).toBe(200);
    expect(await response.text()).toContain('claw_filegen_settings_loaded_rows');
  });

  it('lists every key with its bounds to an admin', async () => {
    const { status, body } = await call(booted, 'GET', '');

    expect(status).toBe(200);
    expect(body['scope']).toBe('filegen');
    const items = body['items'] as Array<Record<string, unknown>>;
    expect(items).toHaveLength(fileGenerationHostRegistry.definitions.length);
    expect(items.find((item) => item['key'] === KEY)).toMatchObject({
      min: 1,
      max: 16,
      default: 2,
      canEdit: true,
    });
  });

  it('changes a value, takes effect at once and audits it', async () => {
    const { status, body } = await call(booted, 'PUT', `/${KEY}`, {
      body: { value: 4, reason: 'more room for files', expectedVersion: 1 },
    });

    expect(status).toBe(200);
    expect(body).toMatchObject({ value: 4, version: 2 });
    expect(
      booted.app.get(CachedSettingsReader).get(FILE_GENERATION_SETTINGS.maxConcurrentJobs),
    ).toBe(4);
    expect(booted.publish).toHaveBeenCalled();
  });

  it('refuses a value out of bounds with 400 and the bounds on the body, never clamping', async () => {
    const { status, body } = await call(booted, 'PUT', `/${KEY}`, {
      body: { value: 17, reason: 'too many at once', expectedVersion: 1 },
    });

    expect(status).toBe(400);
    expect(body).toMatchObject({ min: 1, max: 16 });
    expect(booted.prisma.settings.get(KEY)?.value).toBe('2');
  });

  it('answers 409 with the current version for a stale page', async () => {
    const { status, body } = await call(booted, 'PUT', `/${KEY}`, {
      body: { value: 4, reason: 'stale page', expectedVersion: 9 },
    });

    expect(status).toBe(409);
    expect(body).toMatchObject({ currentVersion: 1 });
    expect(booted.prisma.history).toHaveLength(0);
  });

  it.each([
    ['GET', '', undefined],
    ['PUT', `/${KEY}`, { value: 4, reason: 'not an admin', expectedVersion: 1 }],
  ])('refuses an operator on %s%s', async (method, path, body) => {
    const { status } = await call(booted, method, path, { role: UserRole.OPERATOR, body });

    expect(status).toBe(403);
    expect(booted.prisma.settings.get(KEY)?.value).toBe('2');
  });
});

describe('the two permissions of the settings routes', () => {
  const [shared] = Reflect.getMetadata(
    'imports',
    FileGenerationTunableSettingsModule,
  ) as DynamicModule[];
  const controller = shared?.controllers?.[0] as Type<unknown>;
  const change = { value: 4, reason: 'more room for files', expectedVersion: 1 };

  it('is admin only and brings the permission guard itself', () => {
    expect(Reflect.getMetadata(ROLES_KEY, controller)).toEqual([UserRole.ADMIN]);
    // No APP_GUARD of this service checks permissions, so without this they would not be enforced.
    expect(Reflect.getMetadata(GUARDS_METADATA, controller)).toEqual([PermissionGuard]);
  });

  it.each([
    ['list', Permission.ADMIN_SYSTEM_VIEW],
    ['history', Permission.ADMIN_SYSTEM_VIEW],
    ['update', Permission.ADMIN_SETTINGS_MANAGE],
    ['reset', Permission.ADMIN_SETTINGS_MANAGE],
  ])('%s needs %s', (method, permission) => {
    const prototype = controller.prototype as Record<string, object>;
    expect(Reflect.getMetadata(REQUIRE_PERMISSIONS_KEY, prototype[method] ?? {})).toEqual([
      permission,
    ]);
  });

  // The guard trusts an ADMIN role claim, so this caller has another one and RolesGuard is left out.
  it.each<[string, readonly Permission[], number, number]>([
    ['neither permission', [], 403, 403],
    ['only the reading one', [Permission.ADMIN_SYSTEM_VIEW], 200, 403],
    ['only the changing one', [Permission.ADMIN_SETTINGS_MANAGE], 403, 403],
  ])('a caller who holds %s is refused the rest', async (_name, permissions, read, write) => {
    const booted = await boot(permissions);
    try {
      const role = UserRole.OPERATOR;
      expect((await call(booted, 'GET', '', { role })).status).toBe(read);
      expect((await call(booted, 'GET', `/${KEY}/history`, { role })).status).toBe(read);
      const put = await call(booted, 'PUT', `/${KEY}`, { role, body: change });
      expect(put.status).toBe(write);
      expect(booted.prisma.settings.get(KEY)?.value).toBe('2');
    } finally {
      await booted.app.close();
    }
  });
});
