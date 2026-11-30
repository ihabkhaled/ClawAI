/// <reference types="vite/client" />
import 'reflect-metadata';

import { IS_PUBLIC_KEY, ROLES_KEY } from '@claw/shared-auth';
import { REQUIRE_PERMISSIONS_KEY } from '@claw/shared-entitlements';
import { Permission } from '@claw/shared-types';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';

import { ROUTE_CASES, RouteAccess } from './route-access.fixture';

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

/** Every source file that declares a controller, wherever it lives and whatever it is named. */
const controllerFiles = (): string[] =>
  Object.entries(SOURCES)
    .filter(([, source]) => /^@Controller\b/mu.test(source))
    .map(([file]) => file);

type DiscoveredRoute = { handler: string; target: object; controller: object };

async function discoverRoutes(): Promise<DiscoveredRoute[]> {
  const found: DiscoveredRoute[] = [];
  for (const file of controllerFiles()) {
    const exported = (await MODULES[file]?.()) ?? {};
    for (const candidate of Object.values(exported)) {
      if (typeof candidate !== 'function') continue;
      if (Reflect.getMetadata(PATH_METADATA, candidate) === undefined) continue;
      for (const name of Object.getOwnPropertyNames(candidate.prototype)) {
        const target = Object.getOwnPropertyDescriptor(candidate.prototype, name)?.value as object;
        if (name === 'constructor' || !Reflect.hasMetadata(METHOD_METADATA, target)) continue;
        found.push({ handler: `${candidate.name}.${name}`, target, controller: candidate });
      }
    }
  }
  return found;
}

const metadata = <T>(key: string, route: DiscoveredRoute): T | undefined =>
  (Reflect.getMetadata(key, route.target) ?? Reflect.getMetadata(key, route.controller)) as
    T | undefined;

describe('threads route access inventory', () => {
  let routes: DiscoveredRoute[] = [];
  const declared = new Map(ROUTE_CASES.map((route) => [route.handler, route]));

  beforeAll(async () => {
    process.env['THREADS_DATABASE_URL'] ??= 'postgresql://u:p@localhost:5432/threads';
    routes = await discoverRoutes();
  });

  it('declares an access class for every route, and no route that does not exist', () => {
    const actual = routes.map(({ handler }) => handler).sort();

    expect(actual.filter((handler) => !declared.has(handler))).toEqual([]);
    expect([...declared.keys()].filter((handler) => !actual.includes(handler))).toEqual([]);
    expect(declared.size).toBe(ROUTE_CASES.length);
  });

  it('keeps every public-read route unauthenticated', () => {
    const wrong = routes.filter(
      (route) =>
        declared.get(route.handler)?.access === RouteAccess.PUBLIC_READ &&
        metadata<boolean>(IS_PUBLIC_KEY, route) !== true,
    );

    expect(wrong.map(({ handler }) => handler)).toEqual([]);
  });

  it('keeps every owner, generation and moderation route behind sign-in', () => {
    const needSignIn = [
      RouteAccess.OWNER_MANAGEMENT,
      RouteAccess.GENERATION,
      RouteAccess.CONDITIONAL_GENERATION,
      RouteAccess.MODERATION,
    ];
    const wrong = routes.filter((route) => {
      const access = declared.get(route.handler)?.access;
      return (
        access !== undefined &&
        needSignIn.includes(access) &&
        metadata<boolean>(IS_PUBLIC_KEY, route) === true
      );
    });

    expect(wrong.map(({ handler }) => handler)).toEqual([]);
  });

  // A permission decorator on a mixed controller would also close the reading and owner routes
  // beside the one it was meant for. Generation is gated inside the services instead.
  it('puts a permission decorator on moderation routes only, and no role decorator at all', () => {
    for (const route of routes) {
      const permissions = metadata<Permission[]>(REQUIRE_PERMISSIONS_KEY, route);
      const expected =
        declared.get(route.handler)?.access === RouteAccess.MODERATION
          ? [Permission.THREAD_PUBLICATIONS_MODERATE]
          : undefined;

      expect([route.handler, permissions]).toEqual([route.handler, expected]);
      expect([route.handler, metadata(ROLES_KEY, route)]).toEqual([route.handler, undefined]);
    }
  });
});
