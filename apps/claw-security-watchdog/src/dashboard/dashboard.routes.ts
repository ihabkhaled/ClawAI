import type { IncomingMessage } from 'node:http';
import type { RouteResult } from '../alerting/http/admin-watchdog-alerts.routes';
import { authenticateLiveAdmin } from '../alerting/http/authenticate-admin-request';
import { lookupSessionState, type SessionStateLookup } from '../alerting/http/session-state-lookup';
import { parseInsightsWindow } from '../explorer/query-params';
import { DASHBOARD_PATH } from './dashboard.constants';
import { assembleDashboard } from './dashboard-assembly';
import { MongoDashboardReader } from './dashboard-reader';
import type { DashboardReaderPort } from './dashboard.types';

export interface DashboardRouteDeps {
  reader?: DashboardReaderPort;
  sessions?: SessionStateLookup;
  now?: () => Date;
}

/** `GET /api/admin/watchdog/dashboard?window=24h|7d|30d`. Returns null for any other request. */
export async function routeDashboard(
  request: IncomingMessage,
  url: URL,
  deps: DashboardRouteDeps = {},
): Promise<RouteResult | null> {
  if (request.method !== 'GET' || url.pathname !== DASHBOARD_PATH) return null;
  const {
    reader = new MongoDashboardReader(),
    sessions = lookupSessionState,
    now = (): Date => new Date(),
  } = deps;
  await authenticateLiveAdmin(request.headers.authorization, sessions);
  const window = parseInsightsWindow(url.searchParams);
  const at = now();
  return { statusCode: 200, body: assembleDashboard(window, at, await reader.read(window, at)) };
}
