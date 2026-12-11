/**
 * `GET /api/admin/watchdog/{on-call,posture,ops-status}` (ADR-284). Read-only; every one is admin
 * with a live session. Returns null for any other request.
 */
import type { IncomingMessage } from 'node:http';
import type { RouteResult } from '../alerting/http/admin-watchdog-alerts.routes';
import { authenticateLiveAdmin } from '../alerting/http/authenticate-admin-request';
import { withImpact } from './deployments/deployment-impact';
import { defaultOperationsDeps, postureDeps, type OperationsDeps } from './operations-deps';
import { parseMonth, readPosture } from './posture/posture-month';

const BASE = '/api/admin/watchdog/';
const DEPLOYMENTS_SHOWN = 10;

async function onCall(deps: OperationsDeps): Promise<unknown> {
  const now = deps.now();
  const [latest] = await deps.deployments.latest(1);
  return {
    generatedAt: now.toISOString(),
    watchers: deps.watchers(now),
    ...(await deps.onCall.urgentAlerts(now)),
    lastDeployment: latest === undefined ? null : { at: latest.at.toISOString(), sha: latest.sha },
  };
}

async function opsStatus(deps: OperationsDeps): Promise<unknown> {
  const now = deps.now();
  return {
    generatedAt: now.toISOString(),
    watchers: deps.watchers(now),
    exposure: { hostname: deps.exposureTarget(), report: await deps.exposure.load() },
    exploitWatch: await deps.exploitWatch.load(),
    deployments: await withImpact(
      await deps.deployments.latest(DEPLOYMENTS_SHOWN),
      deps.countAlerts,
    ),
  };
}

const ROUTES: Readonly<Record<string, (deps: OperationsDeps, url: URL) => Promise<unknown>>> = {
  'on-call': onCall,
  'ops-status': opsStatus,
  posture: (deps, url) => {
    const now = deps.now();
    return readPosture(postureDeps(deps), parseMonth(url.searchParams.get('month'), now), now);
  },
};

export async function routeOperations(
  request: IncomingMessage,
  url: URL,
  deps: OperationsDeps = defaultOperationsDeps(),
): Promise<RouteResult | null> {
  if (request.method !== 'GET' || !url.pathname.startsWith(BASE)) return null;
  const name = url.pathname.slice(BASE.length);
  if (!Object.hasOwn(ROUTES, name)) return null;
  // eslint-disable-next-line security/detect-object-injection -- `name` passed the own-key check.
  const handler = ROUTES[name];
  if (handler === undefined) return null;
  await authenticateLiveAdmin(request.headers.authorization, deps.sessions);
  return { statusCode: 200, body: await handler(deps, url) };
}
