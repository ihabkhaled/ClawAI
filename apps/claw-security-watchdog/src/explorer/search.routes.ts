import type { RouteResult } from '../alerting/http/admin-watchdog-alerts.routes';
import { authenticateLiveAdmin } from '../alerting/http/authenticate-admin-request';
import { lookupSessionState, type SessionStateLookup } from '../alerting/http/session-state-lookup';
import type { SearchReaderPort } from './explorer.types';
import { parseActionsQuery, parseAlertsQuery } from './query-params';

/** `GET /api/admin/watchdog/alerts/search` — search, filter, sort, paginate, facets over alerts. */
export async function handleSearchAlerts(
  authorizationHeader: string | undefined,
  params: URLSearchParams,
  reader: SearchReaderPort,
  sessions: SessionStateLookup = lookupSessionState,
): Promise<RouteResult> {
  await authenticateLiveAdmin(authorizationHeader, sessions);
  return { statusCode: 200, body: await reader.searchAlerts(parseAlertsQuery(params)) };
}

/** `GET /api/admin/watchdog/actions/search` — the same over the action audit log. */
export async function handleSearchActions(
  authorizationHeader: string | undefined,
  params: URLSearchParams,
  reader: SearchReaderPort,
  sessions: SessionStateLookup = lookupSessionState,
): Promise<RouteResult> {
  await authenticateLiveAdmin(authorizationHeader, sessions);
  return { statusCode: 200, body: await reader.searchActions(parseActionsQuery(params)) };
}
