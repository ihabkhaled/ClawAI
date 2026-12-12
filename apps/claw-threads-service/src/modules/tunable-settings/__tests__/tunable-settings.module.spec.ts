import 'reflect-metadata';

import { Global, type INestApplication, Module, type Type } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { APP_GUARD, ModulesContainer } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ROLES_KEY, RolesGuard } from '@claw/shared-auth';
import { REQUIRE_PERMISSIONS_KEY } from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { CachedSettingsReader } from '@claw/shared-settings';
import { Permission, UserRole } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { MetricsController } from '../../metrics/controllers/metrics.controller';
import { ThreadsMetricsService } from '../../metrics/services/threads-metrics.service';
import { TUNABLE_SETTINGS_ROUTE_PREFIX } from '../constants/tunable-settings.constants';
import { threadsSettingsRegistry } from '../settings/threads.settings';
import { TunableSettingsModule } from '../tunable-settings.module';
import { InMemorySettingsPrisma } from './support/in-memory-settings-prisma.helper';

const BASE = TUNABLE_SETTINGS_ROUTE_PREFIX;

/** What a feature module of the service does: imports the wrapper and injects the reader by class. */
@Module({ imports: [TunableSettingsModule] })
class FeatureModule {}

async function boot(): Promise<{
  app: INestApplication;
  prisma: InMemorySettingsPrisma;
  url: string;
}> {
  const prisma = new InMemorySettingsPrisma();
  @Global()
  @Module({
    // RabbitMQModule is global in the real app; the default audit publisher logs through its service.
    providers: [
      { provide: PrismaService, useValue: prisma },
      { provide: RabbitMQService, useValue: { publish: vi.fn().mockResolvedValue(undefined) } },
    ],
    exports: [PrismaService, RabbitMQService],
  })
  class FakePrismaModule {}

  const moduleRef = await Test.createTestingModule({
    imports: [FakePrismaModule, FeatureModule, TunableSettingsModule],
    providers: [{ provide: APP_GUARD, useClass: RolesGuard }],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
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
  await app.init();
  await app.listen(0, '127.0.0.1');
  return { app, prisma, url: await app.getUrl() };
}

async function call(
  url: string,
  method: string,
  path: string,
  options: { body?: unknown; role?: string } = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${url}/${BASE}${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-role': options.role ?? UserRole.ADMIN },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe('threads TunableSettingsModule (the shared module wired to this service)', () => {
  let booted: Awaited<ReturnType<typeof boot>>;

  beforeEach(async () => {
    booted = await boot();
  });

  afterEach(async () => {
    await booted.app.close();
  });

  it('seeds the three defaults on boot and serves them through the reader other modules inject', () => {
    expect([...booted.prisma.settings.keys()].sort()).toEqual(
      [...threadsSettingsRegistry.keys()].sort(),
    );
    const reader = booted.app.get(CachedSettingsReader);
    expect(reader.get(threadsSettingsRegistry.settings.maxActiveGenerationsPerOwner)).toBe(3);
    expect(reader.get(threadsSettingsRegistry.settings.formatAttemptsPerDay)).toBe(10);
    expect(reader.get(threadsSettingsRegistry.settings.commentsPerMinute)).toBe(5);
  });

  it('adds its series to the one metrics scrape of this service', () => {
    const scrape = booted.app.get(ThreadsMetricsService).render();
    expect(scrape).toContain('claw_threads_settings_loaded_rows');
    expect(new MetricsController(booted.app.get(ThreadsMetricsService)).scrape()).toBe(scrape);
  });

  it('serves the admin list at admin/threads/tunable-settings with the bounds of every key', async () => {
    const { status, body } = await call(booted.url, 'GET', '');

    expect(status).toBe(200);
    expect(body['scope']).toBe('threads');
    const items = body['items'] as Array<Record<string, unknown>>;
    expect(items.map((item) => item['key'])).toEqual([
      'threads.maxActiveGenerationsPerOwner',
      'threads.formatAttemptsPerDay',
      'threads.commentsPerMinute',
    ]);
    expect(items.find((item) => item['key'] === 'threads.formatAttemptsPerDay')).toMatchObject({
      min: 3,
      max: 10,
      default: 10,
      canEdit: true,
    });
  });

  it('refuses a non-admin before any settings code runs', async () => {
    const { status } = await call(booted.url, 'GET', '', { role: UserRole.USER });
    expect(status).toBe(403);
  });

  it('lowers the format attempts cap and the reader serves it at once', async () => {
    const { status, body } = await call(booted.url, 'PUT', '/threads.formatAttemptsPerDay', {
      body: { value: 6, reason: 'format spend is high this week', expectedVersion: 1 },
    });

    expect(status).toBe(200);
    expect(body).toMatchObject({ value: 6, version: 2 });
    expect(
      booted.app
        .get(CachedSettingsReader)
        .get(threadsSettingsRegistry.settings.formatAttemptsPerDay),
    ).toBe(6);
    expect(booted.prisma.history).toHaveLength(1);
  });

  // Tighten-only, through the real route: 11 is above the ceiling, 2 below the daily pass limit. The body carries
  // the bounds (this service's own exception shape), and the stored value is untouched.
  it.each([11, 2])(
    'refuses %i for the format attempts cap with 400 and the bounds, never clamping',
    async (value) => {
      const { status, body } = await call(booted.url, 'PUT', '/threads.formatAttemptsPerDay', {
        body: { value, reason: 'try to move the guard', expectedVersion: 1 },
      });

      expect(status).toBe(400);
      expect(body).toMatchObject({ min: 3, max: 10, statusCode: 400 });
      expect(typeof body['code']).toBe('string');
      expect(booted.prisma.settings.get('threads.formatAttemptsPerDay')?.value).toBe('10');
    },
  );

  it('answers 409 with the current version for a stale page', async () => {
    const { status, body } = await call(booted.url, 'PUT', '/threads.commentsPerMinute', {
      body: { value: 8, reason: 'stale page', expectedVersion: 9 },
    });

    expect(status).toBe(409);
    expect(body).toMatchObject({ currentVersion: 1, statusCode: 409 });
  });

  it('puts the admin role on the class, the view permission on reads and the manage permission on writes', () => {
    const controller = [...booted.app.get(ModulesContainer).values()]
      .flatMap((module) => [...module.controllers.values()])
      .map(({ metatype }) => metatype as Type<Record<string, unknown>>)
      .find((metatype) => Reflect.getMetadata(PATH_METADATA, metatype) === BASE);
    expect(controller).toBeDefined();
    const target = controller as Type<Record<string, unknown>>;
    const permissionOf = (method: string): unknown =>
      Reflect.getMetadata(REQUIRE_PERMISSIONS_KEY, target.prototype[method] as object);

    expect(Reflect.getMetadata(ROLES_KEY, target)).toEqual([UserRole.ADMIN]);
    expect(permissionOf('list')).toEqual([Permission.ADMIN_SYSTEM_VIEW]);
    expect(permissionOf('history')).toEqual([Permission.ADMIN_SYSTEM_VIEW]);
    expect(permissionOf('update')).toEqual([Permission.ADMIN_SETTINGS_MANAGE]);
    expect(permissionOf('reset')).toEqual([Permission.ADMIN_SETTINGS_MANAGE]);
  });
});
