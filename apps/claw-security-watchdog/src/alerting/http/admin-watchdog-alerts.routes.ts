import { toAlertSummary } from '../utilities/alert-record-mapper.utility';
import type { WatchdogAlertSummary } from '../types/alerting.types';
import type { WatchdogAlertStorePort, WatchdogDashboardReaderPort } from '../types/ports.types';
import { authenticateAdminRequest } from './authenticate-admin-request';
import { HttpError } from './http-error';
import { parseListLimit } from './parse-list-limit.utility';

export interface RouteResult {
  statusCode: number;
  body: unknown;
}

/**
 * `GET /api/admin/watchdog/alerts` — unread (unacknowledged) alerts, newest first. Gated like
 * every other admin route in the platform (rules/16): see `authenticate-admin-request.ts` for
 * why this is a plain function rather than `AuthGuard` + `RolesGuard` + `@RequirePermissions`.
 */
export async function handleListAlerts(
  authorizationHeader: string | undefined,
  rawLimit: string | null,
  store: WatchdogAlertStorePort,
): Promise<RouteResult> {
  authenticateAdminRequest(authorizationHeader);
  const limit = parseListLimit(rawLimit);
  const documents = await store.listUnread(limit);
  const body: WatchdogAlertSummary[] = documents.map(toAlertSummary);
  return { statusCode: 200, body };
}

/** `POST /api/admin/watchdog/alerts/:id/ack` — acknowledges one alert as the calling admin. */
export async function handleAckAlert(
  authorizationHeader: string | undefined,
  id: string,
  store: WatchdogAlertStorePort,
): Promise<RouteResult> {
  const admin = authenticateAdminRequest(authorizationHeader);
  if (id.trim() === '') {
    throw new HttpError(400, 'INVALID_ALERT_ID', 'Alert id is required');
  }
  const updated = await store.acknowledge(id, admin.id);
  if (updated === null) {
    throw new HttpError(404, 'WATCHDOG_ALERT_NOT_FOUND', 'Alert not found');
  }
  return { statusCode: 200, body: toAlertSummary(updated) };
}

/** `GET /api/admin/watchdog/heartbeats` — the last event each watcher domain recorded. */
export async function handleListHeartbeats(
  authorizationHeader: string | undefined,
  reader: WatchdogDashboardReaderPort,
): Promise<RouteResult> {
  authenticateAdminRequest(authorizationHeader);
  return { statusCode: 200, body: await reader.listHeartbeats() };
}

/** `GET /api/admin/watchdog/actions` — what auto-action did, or would have done in a dry run. */
export async function handleListActions(
  authorizationHeader: string | undefined,
  rawLimit: string | null,
  reader: WatchdogDashboardReaderPort,
): Promise<RouteResult> {
  authenticateAdminRequest(authorizationHeader);
  return { statusCode: 200, body: await reader.listActions(parseListLimit(rawLimit)) };
}
