/* eslint-disable security/detect-non-literal-fs-filename -- reads this service's own source files */
// Every Live & Videos and Highlight Studio route with its gate (design 19, 2026-11-30). The spec
// finds the controllers on disk, so a new route fails here until somebody states its gate:
//
//   NEW_WORK      the full feature-access rule, inside the named service (403, or 503 when unknown)
//   RUNNING       a running session's rule: the last good answer for at most five minutes
//   OWNER         open to the signed-in owner: keep and manage what was made (a foreign id is a 404)
//   STATUS        answers every signed-in caller, a denied one included
//   PUBLIC        answers anyone, signed in or not: limits only, throttled and cached (ADR-256)
//   SIGNED_TOKEN  public, authorized by a short-lived signed token
//   WORKER_TOKEN  the highlight worker's gateway
//   SERVICE       another ClawAI service only: `ServiceTokenGuard`, never a user's token (ADR-271)
//   ADMIN         the admin permission of the feature
//
// The behaviour of each gate is proven by live-sessions-access.spec.ts, enhance.service.spec.ts,
// highlight-feature-access.spec.ts, highlight-probe-route.spec.ts and
// highlight-youtube-access.spec.ts.

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { RequestMethod } from '@nestjs/common';
import { IS_PUBLIC_KEY } from '@claw/shared-auth';
import { REQUIRE_PERMISSIONS_KEY } from '@claw/shared-entitlements';
import { Permission } from '@claw/shared-types';

const MODULES = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ADMIN_PERMISSIONS = new Set<string>([
  Permission.ADMIN_LIVE_MANAGE,
  Permission.ADMIN_HIGHLIGHTS_MANAGE,
]);

type Gate =
  | 'NEW_WORK'
  | 'RUNNING'
  | 'OWNER'
  | 'STATUS'
  | 'PUBLIC'
  | 'SIGNED_TOKEN'
  | 'WORKER_TOKEN'
  | 'SERVICE'
  | 'ADMIN';

/** Where a NEW_WORK or RUNNING route is enforced, and by which call. */
type Enforcement = readonly [file: string, call: string];

const SESSIONS = 'sessions/services/live-sessions.service.ts';
const QUOTE = 'highlights/jobs/services/highlight-quote.service.ts';
const UPLOADS = 'highlights/upload/services/highlight-upload-route.service.ts';
const LIFECYCLE = 'highlights/jobs/services/highlight-job-lifecycle.service.ts';
const RECUT = 'highlights/jobs/services/highlight-clip-edit.service.ts';
const PUBLISH = 'highlights/youtube/services/highlight-publication-create.service.ts';
const CONTROL = 'highlights/youtube/services/highlight-publication-control.service.ts';
const CONNECT = 'highlights/youtube/services/highlight-youtube-connect.service.ts';
const OWN_VIDEOS = 'highlights/youtube/services/highlight-own-videos.service.ts';
const TIKTOK_POST = 'highlights/tiktok/services/highlight-tiktok-post.service.ts';
const TIKTOK_CONNECT = 'highlights/tiktok/services/highlight-tiktok-connect.service.ts';

const newWork = (file: string): readonly [Gate, Enforcement] => [
  'NEW_WORK',
  [file, '.requireNewWork('],
];

const ROUTES: Readonly<Record<string, Gate | readonly [Gate, Enforcement]>> = {
  // Live & Videos
  'GET live/config': 'STATUS',
  'POST live/sources/resolve': newWork(SESSIONS),
  'POST live/sessions': newWork(SESSIONS),
  'POST live/sessions/:sessionId/approve-credits': newWork(SESSIONS),
  'PATCH live/sessions/:sessionId': newWork(SESSIONS),
  'POST live/events/:eventId/enhance': newWork('enhance/services/enhance.service.ts'),
  'POST live/sessions/:sessionId/heartbeat': ['RUNNING', [SESSIONS, '.runningDecision(']],
  'POST live/sessions/:sessionId/audio': [
    'RUNNING',
    ['sessions/services/live-capture.service.ts', '.requireRunning('],
  ],
  'DELETE live/sessions/:sessionId': 'OWNER',
  'POST live/sessions/:sessionId/close': 'SIGNED_TOKEN',
  // A revoked session is detached at its next beat, which closes its stream and its proxy.
  'GET live/sessions/:sessionId/stream': 'OWNER',
  'GET live/streams/:streamId/hls/p': 'OWNER',
  'GET live/streams/:streamId/hls/:file': 'OWNER',
  'GET live/usage': 'OWNER',
  'GET live/history': 'OWNER',
  'GET live/history/:sessionId/events': 'OWNER',
  'GET live/events/:eventId/versions': 'OWNER',
  'POST live/history/:sessionId/export': 'OWNER',
  'DELETE live/history': 'OWNER',
  'DELETE live/history/:sessionId': 'OWNER',
  'GET live/admin/overview': 'ADMIN',
  'POST live/admin/runs/:runId/stop': 'ADMIN',
  'GET live/admin/users/:userId/usage': 'ADMIN',
  'GET live/admin/policy': 'ADMIN',
  'PUT live/admin/policy': 'ADMIN',
  'POST live/admin/policy/rollback': 'ADMIN',

  // Chat link analysis: chat-service's calls, never a user's.
  'POST internal/media-links/describe': 'SERVICE',
  'POST internal/media-links/fetch': 'SERVICE',
  'POST internal/platform-media/deliver': 'SERVICE',

  // Highlight Studio
  'GET highlights/config': 'STATUS',
  // The plan limits for visitors (marketing and pricing pages): not behind the feature switch, no price.
  'GET highlights/plans': 'PUBLIC',
  // Read by Prometheus on the Docker network; nginx never routes it (tools/__tests__ metrics checks).
  'GET metrics': 'PUBLIC',
  'POST highlights/sources/probe': newWork(
    'highlights/media/services/highlight-probe-route.service.ts',
  ),
  'POST highlights/uploads': newWork(UPLOADS),
  'POST highlights/uploads/:id/complete': newWork(UPLOADS),
  'POST highlights/estimates': newWork(QUOTE),
  'POST highlights/models/eligibility': newWork(QUOTE),
  'POST highlights/jobs': newWork('highlights/jobs/services/highlight-job-create.service.ts'),
  'POST highlights/jobs/:id/resume': newWork(LIFECYCLE),
  'POST highlights/jobs/:id/continue': newWork(
    'highlights/jobs/services/highlight-job-continue.service.ts',
  ),
  'POST highlights/jobs/:id/rights': newWork(LIFECYCLE),
  'POST highlights/clips/:id/publications': newWork(PUBLISH),
  'POST highlights/jobs/:id/publications': newWork(PUBLISH),
  'POST highlights/publications/:id/retry': newWork(CONTROL),
  'POST highlights/publications/:id/visibility': newWork(CONTROL),
  'POST highlights/youtube/oauth/start': newWork(CONNECT),
  'POST highlights/youtube/oauth/complete': newWork(CONNECT),
  // The wizard's picker of the channel's own uploads (ADR-260): new work, owner-scoped, nothing stored.
  'GET highlights/youtube/videos': newWork(OWN_VIDEOS),
  'GET highlights/youtube/live-streams': newWork(OWN_VIDEOS),
  'POST highlights/jobs/:id/tiktok/posts': newWork(TIKTOK_POST),
  'POST highlights/tiktok/oauth/start': newWork(TIKTOK_CONNECT),
  'POST highlights/tiktok/oauth/complete': newWork(TIKTOK_CONNECT),
  'GET highlights/tiktok/accounts/:id/creator-info': newWork(
    'highlights/tiktok/services/highlight-tiktok-account.service.ts',
  ),
  // A chunk is the owner's own upload, created under the full rule; the platform switches still apply.
  'POST highlights/uploads/:id/chunks/:index': 'OWNER',
  'GET highlights/uploads/:id': 'OWNER',
  'DELETE highlights/uploads/:id': 'OWNER',
  'GET highlights/jobs': 'OWNER',
  'GET highlights/jobs/:id/retry-draft': newWork(
    'highlights/jobs/services/highlight-retry-draft.service.ts',
  ),
  'GET highlights/jobs/:id': 'OWNER',
  'POST highlights/jobs/:id/cancel': 'OWNER',
  'DELETE highlights/jobs/:id': 'OWNER',
  'GET highlights/jobs/:id/clips': 'OWNER',
  // Maybe clips (owner decision 8): reading the list is the owner's; a pick renders, so it is new work.
  'GET highlights/jobs/:id/maybes': 'OWNER',
  'POST highlights/jobs/:id/maybes/:candidateId/pick': newWork(
    'highlights/jobs/services/highlight-maybe.service.ts',
  ),
  'GET highlights/jobs/:id/stream': 'OWNER',
  'PATCH highlights/clips/:id': 'OWNER',
  'POST highlights/clips/:id/edits': newWork(RECUT),
  'DELETE highlights/clips/:id': 'OWNER',
  'POST highlights/clips/:id/media-tokens': 'OWNER',
  'GET highlights/media/:token': 'SIGNED_TOKEN',
  'POST highlights/publications/:id/cancel': 'OWNER',
  'GET highlights/youtube/accounts': 'OWNER',
  'DELETE highlights/youtube/accounts/:id': 'OWNER',
  'GET highlights/tiktok/accounts': 'OWNER',
  'DELETE highlights/tiktok/accounts/:id': 'OWNER',
  'GET highlights/tiktok/posts': 'OWNER',
  'POST highlights/tiktok/posts/:id/cancel': 'OWNER',
  'GET highlights/admin/overview': 'ADMIN',
  'GET highlights/admin/jobs': 'ADMIN',
  'POST highlights/admin/jobs/:id/stop': 'ADMIN',
  'GET highlights/admin/users/:userId/usage': 'ADMIN',
  'GET highlights/admin/policy': 'ADMIN',
  'PUT highlights/admin/policy': 'ADMIN',
  'POST highlights/admin/policy/rollback': 'ADMIN',
  'GET highlights/admin/youtube-app': 'ADMIN',
  'PUT highlights/admin/youtube-app': 'ADMIN',
  'GET highlights/admin/tiktok-app': 'ADMIN',
  'PUT highlights/admin/tiktok-app': 'ADMIN',
  'GET highlights/admin/source-fetch': 'ADMIN',
  'PUT highlights/admin/source-fetch': 'ADMIN',
  'POST highlights/admin/source-fetch/test': 'ADMIN',
};

type Found = { route: string; isPublic: boolean; permissions: string[]; guards: string[] };

function controllerFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' || entry.name === 'health' ? [] : controllerFiles(path);
    }
    return entry.name.endsWith('.controller.ts') ? [path] : [];
  });
}

const meta = <TValue>(key: string, target: object): TValue | undefined =>
  Reflect.getMetadata(key, target) as TValue | undefined;

function routesOf(controller: { new (...args: never[]): unknown; prototype: object }): Found[] {
  const base = meta<string>('path', controller);
  if (base === undefined) return [];
  return Object.getOwnPropertyNames(controller.prototype).flatMap((name) => {
    const handler = Object.getOwnPropertyDescriptor(controller.prototype, name)?.value as unknown;
    if (typeof handler !== 'function' || name === 'constructor') return [];
    const method = meta<RequestMethod>('method', handler);
    if (method === undefined) return [];
    const path = [base, meta<string>('path', handler) ?? '']
      .join('/')
      .split('/')
      .filter((part) => part !== '')
      .join('/');
    const both = <TValue>(key: string): TValue | undefined =>
      meta<TValue>(key, handler) ?? meta<TValue>(key, controller);
    const guards = [controller, handler].flatMap(
      (target) => meta<Array<{ name: string }>>('__guards__', target) ?? [],
    );
    return [
      {
        route: `${RequestMethod[method] ?? ''} ${path}`,
        isPublic: both<boolean>(IS_PUBLIC_KEY) === true,
        permissions: both<string[]>(REQUIRE_PERMISSIONS_KEY) ?? [],
        guards: guards.map((guard) => guard.name),
      },
    ];
  });
}

let found: Found[] = [];

beforeAll(async () => {
  const modules = await Promise.all(
    controllerFiles(MODULES).map(
      (file) => import(/* @vite-ignore */ pathToFileURL(file).href) as Promise<object>,
    ),
  );
  found = modules.flatMap((exported) =>
    Object.values(exported).flatMap((value: unknown) =>
      typeof value === 'function' ? routesOf(value as never) : [],
    ),
  );
}, 120_000);

const gateOf = (entry: Gate | readonly [Gate, Enforcement]): Gate =>
  typeof entry === 'string' ? entry : entry[0];

const isWorkerRoute = (one: Found): boolean => one.guards.includes('HighlightWorkerTokenGuard');

describe('every Live and Highlight route states its gate', () => {
  it('lists exactly the routes the controllers declare', () => {
    const declared = found.filter((one) => !isWorkerRoute(one)).map((one) => one.route);
    expect(declared.sort()).toEqual(Object.keys(ROUTES).sort());
  });

  it('serves the worker gateway only behind the worker token', () => {
    const gateway = found.filter(isWorkerRoute);
    expect(gateway).toHaveLength(12);
    for (const one of gateway) {
      expect([one.route, one.isPublic, one.permissions]).toEqual([one.route, true, []]);
    }
  });

  it('puts the admin permission on every admin route, and no feature permission anywhere', () => {
    for (const one of found.filter((route) => !isWorkerRoute(route))) {
      const entry = ROUTES[one.route];
      const gate = entry === undefined ? null : gateOf(entry);
      if (gate === 'ADMIN') {
        expect([one.route, one.permissions.every((name) => ADMIN_PERMISSIONS.has(name))]).toEqual([
          one.route,
          true,
        ]);
        expect([one.route, one.permissions.length]).toEqual([one.route, 1]);
        expect(one.guards).toContain('PermissionGuard');
      } else {
        // A class-level feature permission would also block reading one's own content.
        expect([one.route, one.permissions]).toEqual([one.route, []]);
      }
      expect([one.route, one.isPublic]).toEqual([
        one.route,
        gate === 'SIGNED_TOKEN' || gate === 'PUBLIC' || gate === 'SERVICE',
      ]);
      // Open to the global JWT guard, so the service token guard is the only door.
      expect([one.route, one.guards.includes('ServiceTokenGuard')]).toEqual([
        one.route,
        gate === 'SERVICE',
      ]);
    }
  });

  it('enforces every new-work and running route inside its service', () => {
    for (const [route, entry] of Object.entries(ROUTES)) {
      if (typeof entry === 'string') {
        expect([route, ['NEW_WORK', 'RUNNING'].includes(entry)]).toEqual([route, false]);
        continue;
      }
      const [file, call] = entry[1];
      const source = readFileSync(join(MODULES, file), 'utf8');
      expect([route, source.includes(call)]).toEqual([route, true]);
    }
  });
});
