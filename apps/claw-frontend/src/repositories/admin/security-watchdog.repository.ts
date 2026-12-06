import { WatchdogFilterField } from '../../enums/watchdog-filter-field.enum';
import type { WatchdogInsightsWindow } from '../../enums/watchdog-insights-window.enum';
import { apiClient } from '../../services/shared/api-client';
import type {
  ListWatchdogActionsQuery,
  WatchdogAction,
  WatchdogAlert,
  WatchdogAlertAckResult,
  WatchdogHeartbeat,
} from '../../types/security-watchdog.types';
import type {
  WatchdogEvent,
  WatchdogHistoryItem,
  WatchdogInsights,
  WatchdogListPage,
  WatchdogQueryValue,
} from '../../types/watchdog-explorer.types';
import { buildWatchdogQueryString } from '../../utilities/watchdog-explorer-query.utility';
import { toWatchdogEnumValue, withWatchdogDomain } from '../../utilities/watchdog-wire.utility';

/**
 * apps/claw-security-watchdog's admin surface, reached through nginx at `/api/v1/admin/watchdog/*`
 * (ADR-274 amended): alerts, ack, heartbeats and actions. The service answers 401/403 itself for anyone
 * who is not an admin. Its words are lowercase ('db-postgres', 'high'); each call translates them to this
 * page's enums once, here.
 */
const BASE = '/admin/watchdog';

export async function listWatchdogAlerts(limit: number): Promise<WatchdogAlert[]> {
  const response = await apiClient.get<WatchdogAlert[]>(`${BASE}/alerts?limit=${limit}`);
  return response.data.map((alert) => ({
    ...withWatchdogDomain(alert),
    severity: toWatchdogEnumValue(alert.severity),
    status: alert.status === undefined ? undefined : alert.status.trim().toLowerCase(),
  })) as WatchdogAlert[];
}

export async function acknowledgeWatchdogAlert(id: string): Promise<WatchdogAlertAckResult> {
  const response = await apiClient.post<WatchdogAlertAckResult>(
    `${BASE}/alerts/${encodeURIComponent(id)}/ack`,
  );
  return response.data;
}

export async function listWatchdogHeartbeats(): Promise<WatchdogHeartbeat[]> {
  const response = await apiClient.get<Array<WatchdogHeartbeat & { state: string }>>(
    `${BASE}/heartbeats`,
  );
  return response.data.map((heartbeat) => ({
    ...withWatchdogDomain(heartbeat),
    state: toWatchdogEnumValue(heartbeat.state),
  })) as WatchdogHeartbeat[];
}

export async function listWatchdogActions(
  query: ListWatchdogActionsQuery,
): Promise<WatchdogAction[]> {
  const limit = query.limit ?? 50;
  const response = await apiClient.get<WatchdogAction[]>(`${BASE}/actions?limit=${limit}`);
  return response.data.map(withWatchdogDomain) as WatchdogAction[];
}

/** A list answer with every part defaulted, so a thin or older answer never crashes the table. */
function normaliseListPage<T>(
  raw: Partial<WatchdogListPage<T>> | null | undefined,
): WatchdogListPage<T> {
  const items = Array.isArray(raw?.items) ? raw.items : [];
  const facets = raw?.facets ?? {};
  return {
    items,
    total: typeof raw?.total === 'number' ? raw.total : items.length,
    page: typeof raw?.page === 'number' ? raw.page : 1,
    pageSize: typeof raw?.pageSize === 'number' ? raw.pageSize : items.length,
    totalPages: typeof raw?.totalPages === 'number' ? raw.totalPages : 1,
    facets: Object.fromEntries(
      Object.values(WatchdogFilterField).map((field) => [
        field,
        Array.isArray(facets[field]) ? facets[field] : [],
      ]),
    ),
  };
}

/** `GET /admin/watchdog/events` — the events explorer (search, filters, sort, paging, facets). */
export async function listWatchdogEvents(
  query: Readonly<Record<string, WatchdogQueryValue>>,
): Promise<WatchdogListPage<WatchdogEvent>> {
  const response = await apiClient.get<Partial<WatchdogListPage<WatchdogEvent>>>(
    `${BASE}/events?${buildWatchdogQueryString(query)}`,
  );
  return normaliseListPage(response.data);
}

/** `GET /admin/watchdog/heartbeats/history` — a row per state change plus a sample every 5 minutes. */
export async function listWatchdogHeartbeatHistory(
  query: Readonly<Record<string, WatchdogQueryValue>>,
): Promise<WatchdogListPage<WatchdogHistoryItem>> {
  const response = await apiClient.get<Partial<WatchdogListPage<WatchdogHistoryItem>>>(
    `${BASE}/heartbeats/history?${buildWatchdogQueryString(query)}`,
  );
  return normaliseListPage(response.data);
}

/** `GET /admin/watchdog/insights?window=` — totals, timeline, top lists and anomalies. */
export async function getWatchdogInsights(
  window: WatchdogInsightsWindow,
): Promise<WatchdogInsights> {
  const response = await apiClient.get<WatchdogInsights>(
    `${BASE}/insights?${buildWatchdogQueryString({ window })}`,
  );
  return {
    ...response.data,
    timeline: response.data.timeline ?? [],
    topSources: response.data.topSources ?? [],
    topKinds: response.data.topKinds ?? [],
    topDomains: response.data.topDomains ?? [],
    anomalies: response.data.anomalies ?? [],
  };
}
