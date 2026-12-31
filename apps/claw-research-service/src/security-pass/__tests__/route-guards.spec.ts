import 'reflect-metadata';

import { describe, expect, it } from 'vitest';

/**
 * Security pass (rule 69), threat 3: every research-service route is either a user route that names the
 * permission it needs, an admin route (admin role or an ADMIN_ permission), or an internal route that is
 * public to the JWT guard ONLY because ServiceTokenGuard stands in front of it under `internal/`.
 * A route with none of these is open to every signed-in user, or to the world.
 */
type ControllerLoader = () => Promise<Record<string, unknown>>;
const CONTROLLER_FILES = (
  import.meta as ImportMeta & { glob: (pattern: string) => Record<string, ControllerLoader> }
).glob('../../**/controllers/*.controller.ts');

type Route = {
  where: string;
  verb: string;
  path: string;
  isPublic: boolean;
  serviceToken: boolean;
  permissions: string[];
  roles: string[];
};

/** Probes that were public before this wave and serve no user data. */
const PROBE_PATHS: ReadonlySet<string> = new Set(['health/', 'metrics/']);

/**
 * The one anonymous read of user data: a shared Deep research link. Its credential is a 256-bit token in the
 * body, checked by the service; `deep-research/__tests__/deep-share.spec.ts` holds its threat tests.
 */
const TOKEN_PATHS: ReadonlySet<string> = new Set(['research/deep/shared/']);

/**
 * A person can always see and stop their own public link, whatever a role later loses and while auth-service is
 * down: signed in, and the service checks the job is theirs (`deep-share.spec.ts`).
 */
const OWNER_ONLY: ReadonlySet<string> = new Set([
  'GET research/deep/jobs/:id/share/',
  'DELETE research/deep/jobs/:id/share/',
]);

/**
 * Open to any signed-in person by owner decision (2026-12-31): translating a report somebody shared with them. No
 * permission applies to another person's link; the share token, the throttle and the daily money cap bound it.
 */
const SIGNED_IN_ONLY: ReadonlySet<string> = new Set([
  'POST research/deep/shared/translations/',
  'POST research/deep/shared/translations/status',
]);

const VERBS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'ALL', 'OPTIONS', 'HEAD'];

function guardNames(target: object): string[] {
  const guards = (Reflect.getMetadata('__guards__', target) ?? []) as Array<{ name?: string }>;
  return guards.map((guard) => guard.name ?? '');
}

async function routesOf(
  file: string,
  load: () => Promise<Record<string, unknown>>,
): Promise<Route[]> {
  const module = await load();
  const routes: Route[] = [];
  for (const exported of Object.values(module)) {
    if (typeof exported !== 'function') {
      continue;
    }
    const base = Reflect.getMetadata('path', exported) as string | string[] | undefined;
    if (base === undefined) {
      continue;
    }
    const prefix = Array.isArray(base) ? (base[0] ?? '') : base;
    for (const name of Object.getOwnPropertyNames(exported.prototype)) {
      const handler = (exported.prototype as Record<string, unknown>)[name];
      if (typeof handler !== 'function') {
        continue;
      }
      const verb = Reflect.getMetadata('method', handler) as number | undefined;
      if (verb === undefined) {
        continue;
      }
      const sub = (Reflect.getMetadata('path', handler) as string | undefined) ?? '';
      const perms = (Reflect.getMetadata('claw:require-permissions', handler) ??
        Reflect.getMetadata('claw:require-permissions', exported) ??
        []) as string[];
      const roles = (Reflect.getMetadata('roles', handler) ??
        Reflect.getMetadata('roles', exported) ??
        []) as string[];
      routes.push({
        where: `${file}:${exported.name}.${name}`,
        verb: VERBS[verb] ?? String(verb),
        path: `${prefix}/${sub}`.replaceAll(/\/+/gu, '/').replace(/^\//u, ''),
        isPublic:
          Reflect.getMetadata('isPublic', handler) === true ||
          Reflect.getMetadata('isPublic', exported) === true,
        serviceToken:
          guardNames(exported).includes('ServiceTokenGuard') ||
          guardNames(handler).includes('ServiceTokenGuard'),
        permissions: perms.map(String),
        roles: roles.map(String),
      });
    }
  }
  return routes;
}

let cached: Promise<Route[]> | null = null;

function allRoutes(): Promise<Route[]> {
  cached ??= Promise.all(
    Object.entries(CONTROLLER_FILES).map(([file, load]) => routesOf(file, load)),
  ).then((lists) => lists.flat());
  return cached;
}

describe('research-service routes (threat 3, access)', () => {
  it('finds routes to check', async () => {
    expect((await allRoutes()).length).toBeGreaterThan(20);
  }, 600_000);

  it('a public route is an internal route behind the service token', async () => {
    const open = (await allRoutes()).filter(
      (route) =>
        route.isPublic &&
        !PROBE_PATHS.has(route.path) &&
        !(TOKEN_PATHS.has(route.path) && route.verb === 'POST') &&
        !(route.serviceToken && route.path.startsWith('internal/')),
    );
    expect(open.map((route) => `${route.where} ${route.verb} ${route.path}`)).toEqual([]);
  });

  it('the token route is exactly one', async () => {
    const found = (await allRoutes()).filter((route) => TOKEN_PATHS.has(route.path));
    expect(found.map((route) => route.verb)).toEqual(['POST']);
  });

  it('every other route names the permission it needs', async () => {
    const bare = (await allRoutes()).filter(
      (route) =>
        !route.isPublic &&
        route.permissions.length === 0 &&
        !OWNER_ONLY.has(`${route.verb} ${route.path}`) &&
        !SIGNED_IN_ONLY.has(`${route.verb} ${route.path}`),
    );
    expect(bare.map((route) => `${route.where} ${route.verb} ${route.path}`)).toEqual([]);
  });

  it('a route that changes providers, the catalog or a job of everybody is admin only', async () => {
    const sensitive = (await allRoutes()).filter(
      (route) =>
        !route.isPublic &&
        route.verb !== 'GET' &&
        /search-provider|catalog|governance|deep\/admin|deep-admin|vendor/u.test(route.path),
    );
    const weak = sensitive.filter(
      (route) =>
        !route.roles.includes('ADMIN') &&
        !route.permissions.some((p) => p.startsWith('ADMIN_') || p.includes('MANAGE')),
    );
    expect(weak.map((route) => `${route.where} ${route.verb} ${route.path}`)).toEqual([]);
  });

  it('a user route that reads or changes a job always takes the signed-in user, never a user id from the client', async () => {
    const jobRoutes = (await allRoutes()).filter(
      (route) => !route.isPublic && route.path.startsWith('research/deep/'),
    );
    expect(jobRoutes.length).toBeGreaterThan(0);
    expect(jobRoutes.every((route) => !/:userId/u.test(route.path))).toBe(true);
  });
});
