import { authenticateLiveAdmin } from '../alerting/http/authenticate-admin-request';
import { lookupSessionState, type SessionStateLookup } from '../alerting/http/session-state-lookup';
import type { RouteResult } from '../alerting/http/admin-watchdog-alerts.routes';
import type { ExplorerReaderPort } from './explorer.types';
import { redactValue } from './export-redact';
import { parseEventsQuery, parseHistoryQuery, parseInsightsWindow } from './query-params';

/** `GET /api/admin/watchdog/events` — search, filter, sort, paginate, facets. */
export async function handleSearchEvents(
  authorizationHeader: string | undefined,
  params: URLSearchParams,
  reader: ExplorerReaderPort,
  sessions: SessionStateLookup = lookupSessionState,
): Promise<RouteResult> {
  await authenticateLiveAdmin(authorizationHeader, sessions);
  const result = await reader.searchEvents(parseEventsQuery(params));
  // Old rows were stored unredacted, so evidence is redacted on the way out, as in alert detail and export.
  const items = result.items.map((item) => redactValue(item));
  return { statusCode: 200, body: { ...result, items } };
}

/** `GET /api/admin/watchdog/heartbeats/history` — state/reason changes and 5-minute samples. */
export async function handleSearchHeartbeatHistory(
  authorizationHeader: string | undefined,
  params: URLSearchParams,
  reader: ExplorerReaderPort,
  sessions: SessionStateLookup = lookupSessionState,
): Promise<RouteResult> {
  await authenticateLiveAdmin(authorizationHeader, sessions);
  return { statusCode: 200, body: await reader.searchHistory(parseHistoryQuery(params)) };
}

/** `GET /api/admin/watchdog/insights` — timeline, top lists, z-score anomalies. */
export async function handleInsights(
  authorizationHeader: string | undefined,
  params: URLSearchParams,
  reader: ExplorerReaderPort,
  sessions: SessionStateLookup = lookupSessionState,
  now: () => Date = () => new Date(),
): Promise<RouteResult> {
  await authenticateLiveAdmin(authorizationHeader, sessions);
  return { statusCode: 200, body: await reader.insights(parseInsightsWindow(params), now()) };
}
