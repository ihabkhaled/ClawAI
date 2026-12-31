import type { RouteResult } from '../alerting/http/admin-watchdog-alerts.routes';
import { authenticateLiveAdmin } from '../alerting/http/authenticate-admin-request';
import { HttpError } from '../alerting/http/http-error';
import { viewLogEvidence } from '../evidence';
import type { LogEvidenceView } from '../evidence/evidence.types';
import { lookupSessionState, type SessionStateLookup } from '../alerting/http/session-state-lookup';
import type { AlertDetailReaderPort } from './alert-detail';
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

/** `GET /api/admin/watchdog/alerts/:id` — one alert with its request, guidance and context. */
export async function handleAlertDetail(
  authorizationHeader: string | undefined,
  id: string,
  reader: AlertDetailReaderPort,
  sessions: SessionStateLookup = lookupSessionState,
  now: () => Date = () => new Date(),
  logEvidence: (alertId: string) => Promise<LogEvidenceView> = viewLogEvidence,
): Promise<RouteResult> {
  await authenticateLiveAdmin(authorizationHeader, sessions);
  const detail = await reader.alertDetail(id, now());
  if (detail === null) {
    throw new HttpError(404, 'WATCHDOG_ALERT_NOT_FOUND', 'Alert not found');
  }
  // Added here only: the AI, export and e-mail paths read the detail without log rows.
  return { statusCode: 200, body: { ...detail, logEvidence: await logEvidence(id) } };
}
