import {
  DASHBOARD_DOMAINS,
  getWatcherSnapshot,
  type WatcherSnapshot,
} from '../../self-protection/index';
import { classifyHeartbeatSeverity } from '../../explorer/classify-severity';
import type { SeverityClass } from '../../explorer/severity.constants';
import { toAlertSummary } from '../utilities/alert-record-mapper.utility';
import type { WatchdogAlertSummary } from '../types/alerting.types';
import type { WatchdogAlertStorePort, WatchdogDashboardReaderPort } from '../types/ports.types';
import { authenticateLiveAdmin } from './authenticate-admin-request';
import { HttpError } from './http-error';
import { parseListLimit } from './parse-list-limit.utility';
import { lookupSessionState, type SessionStateLookup } from './session-state-lookup';

export interface RouteResult {
  statusCode: number;
  body: unknown;
  /** Present when `body` is a ready-made file (a string) to download instead of JSON. */
  file?: { contentType: string; filename: string; truncated: boolean };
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
  sessions: SessionStateLookup = lookupSessionState,
): Promise<RouteResult> {
  await authenticateLiveAdmin(authorizationHeader, sessions);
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
  sessions: SessionStateLookup = lookupSessionState,
): Promise<RouteResult> {
  const admin = await authenticateLiveAdmin(authorizationHeader, sessions);
  if (id.trim() === '') {
    throw new HttpError(400, 'INVALID_ALERT_ID', 'Alert id is required');
  }
  const updated = await store.acknowledge(id, admin.id);
  if (updated === null) {
    throw new HttpError(404, 'WATCHDOG_ALERT_NOT_FOUND', 'Alert not found');
  }
  return { statusCode: 200, body: toAlertSummary(updated) };
}

/** One dashboard domain's row of `GET /api/admin/watchdog/heartbeats` (bare array, no envelope). */
export interface WatchdogHeartbeatRow {
  domain: string;
  state: 'active' | 'idle' | 'silenced';
  reason: string | null;
  message: string;
  lastHeartbeatAt: string | null;
  lastEventAt: string | null;
  /** `lastHeartbeatAt ?? lastEventAt`, kept for dashboards written before the watcher registry. */
  lastSeenAt: string | null;
  /** Display class of the watcher's state: silenced is critical, a real gap medium, else low. */
  severity: SeverityClass;
  /** Observed seconds between this watcher's heartbeats (smoothed); null before two heartbeats. */
  intervalSeconds: number | null;
}

/** Merges the watcher registry (liveness + declared status) with the last event per domain. */
export function buildHeartbeatRows(
  snapshot: readonly WatcherSnapshot[],
  lastEvents: readonly { domain: string; lastSeenAt: string | null }[],
): WatchdogHeartbeatRow[] {
  const eventByDomain = new Map(lastEvents.map((row) => [row.domain, row.lastSeenAt]));
  const snapshotByDomain = new Map(snapshot.map((row) => [row.domain, row]));
  const domains = [
    ...DASHBOARD_DOMAINS.map(String),
    ...[...snapshotByDomain.keys()].filter((d) => !DASHBOARD_DOMAINS.includes(d)),
  ];
  return domains.map((domain) => {
    const row = snapshotByDomain.get(domain);
    const lastEventAt = eventByDomain.get(domain) ?? null;
    const lastHeartbeatAt = row?.lastHeartbeatAt ? row.lastHeartbeatAt.toISOString() : null;
    const state = row?.state ?? 'silenced';
    const reason = row ? row.reason : 'not-reporting';
    return {
      domain,
      state,
      reason,
      message: row?.message ?? `No watcher reports for ${domain}.`,
      lastHeartbeatAt,
      lastEventAt,
      lastSeenAt: lastHeartbeatAt ?? lastEventAt,
      severity: classifyHeartbeatSeverity({ state, reason }),
      intervalSeconds: row?.intervalSeconds ?? null,
    };
  });
}

/** `GET /api/admin/watchdog/heartbeats` — per dashboard domain: watcher state plus last event. */
export async function handleListHeartbeats(
  authorizationHeader: string | undefined,
  reader: WatchdogDashboardReaderPort,
  sessions: SessionStateLookup = lookupSessionState,
  snapshotProvider: () => WatcherSnapshot[] = getWatcherSnapshot,
): Promise<RouteResult> {
  await authenticateLiveAdmin(authorizationHeader, sessions);
  const lastEvents = await reader.listHeartbeats();
  return { statusCode: 200, body: buildHeartbeatRows(snapshotProvider(), lastEvents) };
}

/** `GET /api/admin/watchdog/actions` — what auto-action did, or would have done in a dry run. */
export async function handleListActions(
  authorizationHeader: string | undefined,
  rawLimit: string | null,
  reader: WatchdogDashboardReaderPort,
  sessions: SessionStateLookup = lookupSessionState,
): Promise<RouteResult> {
  await authenticateLiveAdmin(authorizationHeader, sessions);
  return { statusCode: 200, body: await reader.listActions(parseListLimit(rawLimit)) };
}
