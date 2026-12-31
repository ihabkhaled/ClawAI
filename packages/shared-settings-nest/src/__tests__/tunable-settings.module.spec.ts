import {
  type CanActivate,
  type ExecutionContext,
  Global,
  HttpException,
  type INestApplication,
  Injectable,
  Module,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { vi } from 'vitest';
import { CachedSettingsReader } from '@claw/shared-settings';

import { TunableSettingsModule } from '../tunable-settings.module';
import { TunableSettingsRepository } from '../repositories/tunable-settings.repository';
import {
  buildOptions,
  CapturingAuditPublisher,
  READ_PERMISSION_KEY,
  WRITE_PERMISSION_KEY,
} from './support/module-options.helper';
import { demoRegistry } from './support/demo-registry.helper';
import { InMemorySettingsDatabase } from '../testing';

const BASE = 'admin/demo/tunable-settings';

/** Stands in for the service's permission guard: a route's permission is the metadata its decorator wrote. */
@Injectable()
class MetadataPermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ headers: Record<string, string> }>();
    const granted = (request.headers['x-permissions'] ?? '').split(',');
    const needed = [READ_PERMISSION_KEY, WRITE_PERMISSION_KEY]
      .map((key) => this.reflector.get<string | undefined>(key, context.getHandler()))
      .filter((permission): permission is string => permission !== undefined);
    return needed.every((permission) => granted.includes(permission));
  }
}

type Booted = {
  app: INestApplication;
  url: string;
  prisma: InMemorySettingsDatabase;
  registrar: { registerSection: ReturnType<typeof vi.fn> };
};

async function boot(): Promise<Booted> {
  const prisma = new InMemorySettingsDatabase();
  const registrar = { registerSection: vi.fn() };

  @Global()
  @Module({
    providers: [
      { provide: 'TEST_PRISMA', useValue: prisma },
      { provide: 'TEST_REGISTRAR', useValue: registrar },
    ],
    exports: ['TEST_PRISMA', 'TEST_REGISTRAR'],
  })
  class ServiceInfrastructureModule {}

  const options = buildOptions({
    createException: (failure) =>
      new HttpException(
        { code: failure.code, message: failure.message, details: failure.details },
        failure.status,
      ),
  });
  const moduleRef = await Test.createTestingModule({
    imports: [ServiceInfrastructureModule, TunableSettingsModule.register(options)],
  }).compile();
  const app = moduleRef.createNestApplication();
  app.use(
    (
      request: { headers: Record<string, string>; user?: unknown },
      _response: unknown,
      next: () => void,
    ) => {
      request.user = { id: request.headers['x-user'] ?? 'admin-1', role: 'admin' };
      next();
    },
  );
  app.useGlobalGuards(new MetadataPermissionGuard(app.get(Reflector)));
  await app.init();
  await app.listen(0, '127.0.0.1');
  return { app, url: await app.getUrl(), prisma, registrar };
}

const ALL = 'ADMIN_SYSTEM_VIEW,ADMIN_SETTINGS_MANAGE';

async function call(
  booted: Booted,
  method: string,
  path: string,
  options: { body?: unknown; permissions?: string; user?: string } = {},
): Promise<{ status: number; body: Record<string, unknown> & unknown[] }> {
  const response = await fetch(`${booted.url}/${BASE}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-permissions': options.permissions ?? ALL,
      'x-user': options.user ?? 'admin-1',
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  return { status: response.status, body: (await response.json()) as never };
}

describe('TunableSettingsModule.register (a real Nest app over an in-memory Prisma)', () => {
  let booted: Booted;

  beforeEach(async () => {
    CapturingAuditPublisher.lines = [];
    booted = await boot();
  });

  afterEach(async () => {
    await booted.app.close();
  });

  it('seeds every default on boot, loads the reader and registers the metrics section', async () => {
    expect(booted.prisma.settings.size).toBe(demoRegistry.definitions.length);
    expect(booted.registrar.registerSection).toHaveBeenCalledTimes(1);
    const reader = booted.app.get(CachedSettingsReader);
    expect(reader.get(demoRegistry.settings.limit)).toBe(10);
    expect(booted.app.get(TunableSettingsRepository)).toBeInstanceOf(TunableSettingsRepository);
  });

  it('exports the reader to modules that import it (other modules inject it by class)', () => {
    expect(Reflect.getMetadata('exports', TunableSettingsModule)).toBeUndefined();
    const dynamic = TunableSettingsModule.register(buildOptions());
    expect(dynamic.exports).toEqual([CachedSettingsReader]);
    expect(dynamic.controllers).toHaveLength(1);
  });

  it('lists the definitions with their bounds under the service route prefix', async () => {
    const { status, body } = await call(booted, 'GET', '');

    expect(status).toBe(200);
    expect(body['scope']).toBe('demo');
    const items = body['items'] as Array<Record<string, unknown>>;
    expect(items.map((item) => item['key'])).toEqual([
      'demo.limit',
      'demo.ceiling',
      'demo.tokenWindow',
    ]);
    expect(items[0]).toMatchObject({ min: 1, max: 100, default: 10, version: 1, canEdit: true });
  });

  it('changes a number, takes effect on this replica at once, and audits the row it wrote', async () => {
    const { status, body } = await call(booted, 'PUT', '/demo.limit', {
      body: { value: 25, reason: 'raise for launch', expectedVersion: 1 },
    });

    expect(status).toBe(200);
    expect(body).toMatchObject({ value: 25, version: 2 });
    expect(booted.app.get(CachedSettingsReader).get(demoRegistry.settings.limit)).toBe(25);
    expect(CapturingAuditPublisher.lines).toHaveLength(1);
    expect(CapturingAuditPublisher.lines[0]).toMatchObject({
      action: 'settings.changed',
      actorUserId: 'admin-1',
      metadata: { key: 'demo.limit', version: 2, reason: 'raise for launch', newValue: '25' },
    });
  });

  it('answers 409 with the current version for a stale page, writing and auditing nothing', async () => {
    const { status, body } = await call(booted, 'PUT', '/demo.limit', {
      body: { value: 25, reason: 'stale page', expectedVersion: 7 },
    });

    expect(status).toBe(409);
    expect(body).toMatchObject({
      code: 'SETTING_VERSION_CONFLICT',
      details: { currentVersion: 1 },
    });
    expect(CapturingAuditPublisher.lines).toHaveLength(0);
    expect(booted.prisma.history).toHaveLength(0);
  });

  it('answers 400 with the bounds for an out-of-range value and never clamps it', async () => {
    const { status, body } = await call(booted, 'PUT', '/demo.limit', {
      body: { value: 1000, reason: 'too big', expectedVersion: 1 },
    });

    expect(status).toBe(400);
    expect(body).toMatchObject({ code: 'SETTING_OUT_OF_BOUNDS', details: { min: 1, max: 100 } });
    expect(booted.prisma.settings.get('demo.limit')?.value).toBe('10');
  });

  it('answers 400 "Validation failed" for a write with no reason', async () => {
    const { status, body } = await call(booted, 'PUT', '/demo.limit', {
      body: { value: 25, expectedVersion: 1 },
    });
    expect(status).toBe(400);
    expect(body['message']).toBe('Validation failed');
  });

  it('refuses a write without the write permission and a read without the read permission', async () => {
    const readOnly = 'ADMIN_SYSTEM_VIEW';
    expect((await call(booted, 'GET', '', { permissions: readOnly })).status).toBe(200);
    expect(
      (
        await call(booted, 'PUT', '/demo.limit', {
          permissions: readOnly,
          body: { value: 25, reason: 'sneaky', expectedVersion: 1 },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call(booted, 'DELETE', '/demo.limit', {
          permissions: readOnly,
          body: { reason: 'x' },
        })
      ).status,
    ).toBe(403);
    expect((await call(booted, 'GET', '', { permissions: '' })).status).toBe(403);
    expect(booted.prisma.settings.get('demo.limit')?.value).toBe('10');
  });

  it('resets to the default, audits once, and a repeated reset changes and audits nothing', async () => {
    await call(booted, 'PUT', '/demo.limit', {
      body: { value: 25, reason: 'raise', expectedVersion: 1 },
    });
    CapturingAuditPublisher.lines = [];

    const first = await call(booted, 'DELETE', '/demo.limit', {
      body: { reason: 'back to default' },
    });
    const second = await call(booted, 'DELETE', '/demo.limit', { body: { reason: 'again' } });

    expect(first).toMatchObject({ status: 200, body: { isDefault: true, value: 10, version: 0 } });
    expect(second.status).toBe(200);
    expect(CapturingAuditPublisher.lines).toHaveLength(1);
    expect(CapturingAuditPublisher.lines[0]?.metadata).toMatchObject({
      change: 'reset',
      version: 2,
      reason: 'back to default',
    });
  });

  it('never moves the version backwards: a key reset and set again comes back above its history', async () => {
    await call(booted, 'PUT', '/demo.limit', {
      body: { value: 25, reason: 'raise', expectedVersion: 1 },
    });
    await call(booted, 'DELETE', '/demo.limit', { body: { reason: 'back' } });

    const again = await call(booted, 'PUT', '/demo.limit', {
      body: { value: 30, reason: 'again', expectedVersion: 0 },
    });

    expect(again.body['version']).toBe(3);
  });

  it('serves history newest first, and refuses a page size that would read the audit table', async () => {
    await call(booted, 'PUT', '/demo.limit', {
      body: { value: 25, reason: 'one', expectedVersion: 1 },
    });
    await call(booted, 'PUT', '/demo.limit', {
      body: { value: 26, reason: 'two', expectedVersion: 2 },
    });

    const page = await call(booted, 'GET', '/demo.limit/history?limit=1');
    const tooMany = await call(booted, 'GET', '/demo.limit/history?limit=5000');

    expect(page.status).toBe(200);
    expect(page.body).toMatchObject([{ reason: 'two', version: 3, actor: 'admin-1' }]);
    expect(tooMany.status).toBe(400);
  });

  it('refuses a key that is not <scope>.<name> before it reaches the service', async () => {
    const { status } = await call(booted, 'GET', '/nodot/history');
    expect(status).toBe(400);
  });

  it('writes the metrics section under the registered prefix and counts the change', async () => {
    await call(booted, 'PUT', '/demo.ceiling', {
      body: { value: 80, reason: 'a long enough reason', expectedVersion: 1 },
    });
    const [render] = booted.registrar.registerSection.mock.calls[0] as [() => string];

    const text = render();

    expect(text).toContain(
      'claw_demo_settings_changes_total{key="demo.ceiling",danger="dangerous"} 1',
    );
    expect(text).toContain('claw_demo_settings_loaded_rows 3');
  });
});

describe('the adoption pattern: one wrapper module per service that re-exports the reader', () => {
  it('lets other modules inject CachedSettingsReader by class from the service wrapper, and shares one reader', async () => {
    const prisma = new InMemorySettingsDatabase();
    const registrar = { registerSection: vi.fn() };

    @Global()
    @Module({
      providers: [
        { provide: 'TEST_PRISMA', useValue: prisma },
        { provide: 'TEST_REGISTRAR', useValue: registrar },
      ],
      exports: ['TEST_PRISMA', 'TEST_REGISTRAR'],
    })
    class ServiceInfrastructureModule {}

    // What a service writes once: `modules/tunable-settings/tunable-settings.module.ts`.
    @Module({
      imports: [TunableSettingsModule.register(buildOptions())],
      exports: [TunableSettingsModule],
    })
    class ServiceSettingsModule {}

    @Injectable()
    class FirstConsumer {
      constructor(readonly reader: CachedSettingsReader) {}
    }
    @Injectable()
    class SecondConsumer {
      constructor(readonly reader: CachedSettingsReader) {}
    }
    @Module({
      imports: [ServiceSettingsModule],
      providers: [FirstConsumer],
      exports: [FirstConsumer],
    })
    class FirstFeatureModule {}
    @Module({
      imports: [ServiceSettingsModule],
      providers: [SecondConsumer],
      exports: [SecondConsumer],
    })
    class SecondFeatureModule {}

    const moduleRef = await Test.createTestingModule({
      imports: [ServiceInfrastructureModule, FirstFeatureModule, SecondFeatureModule],
    }).compile();
    await moduleRef.init();

    const first = moduleRef.get(FirstConsumer);
    const second = moduleRef.get(SecondConsumer);
    expect(first.reader).toBeInstanceOf(CachedSettingsReader);
    expect(second.reader).toBe(first.reader);
    expect(first.reader.get(demoRegistry.settings.limit)).toBe(10);
    // one module instance: one seed, one metrics section
    expect(registrar.registerSection).toHaveBeenCalledTimes(1);
    expect(prisma.settings.size).toBe(demoRegistry.definitions.length);
    await moduleRef.close();
  });
});
