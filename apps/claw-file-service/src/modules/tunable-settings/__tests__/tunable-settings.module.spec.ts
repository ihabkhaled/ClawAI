import { InMemorySettingsDatabase } from '@claw/shared-settings-nest/testing';
import { Global, type INestApplication, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { vi } from 'vitest';
import { REQUIRE_PERMISSIONS_KEY } from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { readJobSettings } from '@claw/shared-convert';
import { CachedSettingsReader } from '@claw/shared-settings';
import { Permission } from '@claw/shared-types';

import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { RolesGuard } from '../../../app/guards/roles.guard';
import { ROLES_KEY } from '../../../app/decorators/roles.decorator';
import { UserRole } from '../../../common/enums';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { FileMediaMetricsService } from '../../metrics/services/file-media-metrics.service';
import { fileSettingsRegistry } from '../settings/file.settings';
import { hostedSettingsRegistry } from '../settings/hosted.settings';
import { FileTunableSettingsModule } from '../tunable-settings.module';

const BASE = 'files/admin/tunable-settings';
const KEY = 'file.chunkedUploadMaxOpenSessionsPerUser';

type Booted = {
  app: INestApplication;
  url: string;
  prisma: InMemorySettingsDatabase;
  publish: ReturnType<typeof vi.fn>;
};

async function boot(): Promise<Booted> {
  const prisma = new InMemorySettingsDatabase();
  const publish = vi.fn();

  @Global()
  @Module({
    providers: [
      { provide: PrismaService, useValue: prisma },
      { provide: RabbitMQService, useValue: { publish } },
    ],
    exports: [PrismaService, RabbitMQService],
  })
  class ServiceInfrastructureModule {}

  const moduleRef = await Test.createTestingModule({
    imports: [ServiceInfrastructureModule, FileTunableSettingsModule],
    providers: [
      { provide: APP_FILTER, useClass: GlobalExceptionFilter },
      { provide: APP_GUARD, useClass: RolesGuard },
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

describe('FileTunableSettingsModule (a real Nest app over an in-memory Prisma)', () => {
  let booted: Booted;

  beforeEach(async () => {
    booted = await boot();
  });

  afterEach(async () => {
    await booted.app.close();
  });

  it('seeds the one default on boot and serves it from the reader', () => {
    expect(booted.prisma.settings.get(KEY)?.value).toBe('10');
    expect(
      booted.app
        .get(CachedSettingsReader)
        .get(fileSettingsRegistry.settings.chunkedUploadMaxOpenSessionsPerUser),
    ).toBe(10);
  });

  it('serves the claw_file_settings series on the same scrape as the media series', () => {
    const text = booted.app.get(FileMediaMetricsService).render();

    expect(text).toContain('claw_file_settings_loaded_rows');
    expect(text).toContain('claw_file_chunked_upload_refusals_total');
  });

  it('lists the key with its bounds under files/admin/tunable-settings', async () => {
    const { status, body } = await call(booted, 'GET', '');

    expect(status).toBe(200);
    expect(body['scope']).toBe('file');
    const items = body['items'] as Array<Record<string, unknown>>;
    // Every setting this service stores: its own, the convert worker's (it has no database) and the
    // check of a finished file.
    expect(items).toHaveLength(hostedSettingsRegistry.definitions.length);
    const scopes = new Set(items.map((item) => String(item['key']).split('.')[0]));
    expect(scopes).toEqual(new Set(['file', 'convert', 'office-edit', 'output']));
    expect(items.find((item) => item['key'] === KEY)).toMatchObject({
      key: KEY,
      min: 2,
      max: 10,
      default: 10,
      canEdit: true,
    });
  });

  it('a changed convert.* setting is in the very next job', async () => {
    const { status } = await call(booted, 'PUT', '/convert.maxInputFiles', {
      body: { value: 3, reason: 'smaller batches', expectedVersion: 1 },
    });

    expect(status).toBe(200);
    expect(readJobSettings(booted.app.get(CachedSettingsReader)).maxInputFiles).toBe(3);
  });

  it('lowers the cap, takes effect on this replica at once and audits the change', async () => {
    const { status, body } = await call(booted, 'PUT', `/${KEY}`, {
      body: { value: 4, reason: 'abuse spike on uploads', expectedVersion: 1 },
    });

    expect(status).toBe(200);
    expect(body).toMatchObject({ value: 4, version: 2 });
    expect(
      booted.app
        .get(CachedSettingsReader)
        .get(fileSettingsRegistry.settings.chunkedUploadMaxOpenSessionsPerUser),
    ).toBe(4);
    expect(booted.publish).toHaveBeenCalled();
  });

  it('refuses a raise above the old constant with 400 and the bounds on the body, never clamping', async () => {
    const { status, body } = await call(booted, 'PUT', `/${KEY}`, {
      body: { value: 11, reason: 'try to loosen the bound', expectedVersion: 1 },
    });

    expect(status).toBe(400);
    expect(body).toMatchObject({ min: 2, max: 10 });
    expect(typeof body['code']).toBe('string');
    expect(booted.prisma.settings.get(KEY)?.value).toBe('10');
  });

  it('answers 409 with the current version for a stale page', async () => {
    const { status, body } = await call(booted, 'PUT', `/${KEY}`, {
      body: { value: 4, reason: 'stale page', expectedVersion: 9 },
    });

    expect(status).toBe(409);
    expect(body).toMatchObject({ currentVersion: 1 });
    expect(booted.prisma.history).toHaveLength(0);
  });

  it('keeps every route admin-only: an operator is refused by the role guard', async () => {
    const { status } = await call(booted, 'GET', '', { role: UserRole.OPERATOR });

    expect(status).toBe(403);
  });

  it('puts the admin role on the class, ADMIN_SYSTEM_VIEW on the reads and ADMIN_SETTINGS_MANAGE on the writes', () => {
    const imported = (
      Reflect.getMetadata('imports', FileTunableSettingsModule) as Array<{
        controllers: Array<new () => object>;
      }>
    )[0];
    const controller = imported?.controllers[0] as new () => Record<string, () => void>;

    expect(Reflect.getMetadata('path', controller)).toBe(BASE);
    expect(Reflect.getMetadata(ROLES_KEY, controller)).toEqual([UserRole.ADMIN]);
    const permissionOf = (method: string): unknown =>
      Reflect.getMetadata(REQUIRE_PERMISSIONS_KEY, controller.prototype[method] as object);
    expect(permissionOf('list')).toEqual([Permission.ADMIN_SYSTEM_VIEW]);
    expect(permissionOf('history')).toEqual([Permission.ADMIN_SYSTEM_VIEW]);
    expect(permissionOf('update')).toEqual([Permission.ADMIN_SETTINGS_MANAGE]);
    expect(permissionOf('reset')).toEqual([Permission.ADMIN_SETTINGS_MANAGE]);
  });
});
