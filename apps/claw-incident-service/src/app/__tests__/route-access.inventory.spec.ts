/// <reference types="vite/client" />
import 'reflect-metadata';

import { IS_PUBLIC_KEY, ROLES_KEY } from '@claw/shared-auth';
import { UserRole } from '@claw/shared-types';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';

import { HealRunnerTokenGuard } from '../../modules/incident-fixes/guards/heal-runner-token.guard';

const SOURCES = import.meta.glob<string>(
  ['../../**/*.ts', '!../../generated/**', '!../../**/__tests__/**', '!../../**/*.spec.ts'],
  { query: '?raw', import: 'default', eager: true },
);
const MODULES = import.meta.glob<Record<string, unknown>>([
  '../../**/*.ts',
  '!../../generated/**',
  '!../../**/__tests__/**',
  '!../../**/*.spec.ts',
]);

type Route = { handler: string; path: string; target: object; controller: object };

async function discoverRoutes(): Promise<Route[]> {
  const files = Object.entries(SOURCES)
    .filter(([, source]) => /^@Controller\b/mu.test(source))
    .map(([file]) => file);
  const found: Route[] = [];
  for (const file of files) {
    for (const candidate of Object.values((await MODULES[file]?.()) ?? {})) {
      if (typeof candidate !== 'function') continue;
      const base: unknown = Reflect.getMetadata(PATH_METADATA, candidate);
      if (base === undefined) continue;
      for (const name of Object.getOwnPropertyNames(candidate.prototype)) {
        const target = Object.getOwnPropertyDescriptor(candidate.prototype, name)?.value as object;
        if (name === 'constructor' || !Reflect.hasMetadata(METHOD_METADATA, target)) continue;
        const path = `${String(base)}/${String(Reflect.getMetadata(PATH_METADATA, target))}`;
        found.push({
          handler: `${candidate.name}.${name}`,
          path: path.replaceAll(/\/+/gu, '/'),
          target,
          controller: candidate,
        });
      }
    }
  }
  return found;
}

const metadata = (key: string, route: Route): unknown =>
  Reflect.getMetadata(key, route.target) ?? Reflect.getMetadata(key, route.controller);

describe('incident route access inventory', () => {
  let routes: Route[] = [];

  beforeAll(async () => {
    process.env['INCIDENT_DATABASE_URL'] ??= 'postgresql://localhost:5432/claw_incident';
    routes = await discoverRoutes();
  });

  it('opens nothing without a sign-in but health, the internal metrics and the runner routes', () => {
    const open = routes.filter((route) => metadata(IS_PUBLIC_KEY, route) === true);

    expect(open.map(({ handler }) => handler).sort()).toEqual([
      'HealRunnerController.claim',
      'HealRunnerController.heartbeat',
      'HealRunnerController.submitResult',
      'HealthController.check',
      'MetricsController.scrape',
    ]);
  });

  it('keeps every admin route behind the ADMIN role, and no other route', () => {
    const admin = routes.filter(({ path }) => path.startsWith('incidents/admin'));

    expect(admin.length).toBeGreaterThan(0);
    for (const route of routes) {
      expect([route.handler, metadata(ROLES_KEY, route)]).toEqual([
        route.handler,
        admin.includes(route) ? [UserRole.ADMIN] : undefined,
      ]);
    }
  });

  // The runner signs in with its own secret instead of a user session: without this guard it would be open.
  it('keeps every runner route under internal/ and behind the runner token guard', () => {
    const runner = routes.filter(({ path }) => path.startsWith('internal/'));

    expect(runner.map(({ handler }) => handler).sort()).toEqual([
      'HealRunnerController.claim',
      'HealRunnerController.heartbeat',
      'HealRunnerController.submitResult',
    ]);
    for (const route of runner) {
      expect(Reflect.getMetadata(GUARDS_METADATA, route.controller)).toEqual([
        HealRunnerTokenGuard,
      ]);
    }
  });
});
