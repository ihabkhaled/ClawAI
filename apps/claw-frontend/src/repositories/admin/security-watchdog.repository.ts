import { WATCHDOG_EXPORT_TRUNCATED_HEADER } from '../../constants/watchdog-explorer.constants';
import type { WatchdogExportDataset } from '../../enums/watchdog-export-dataset.enum';
import type { WatchdogExportFormat } from '../../enums/watchdog-export-format.enum';
import { WatchdogFilterField } from '../../enums/watchdog-filter-field.enum';
import type { WatchdogInsightsWindow } from '../../enums/watchdog-insights-window.enum';
import { apiClient } from '../../services/shared/api-client';
import type {
  WatchdogAction,
  WatchdogAlert,
  WatchdogAlertAckResult,
  WatchdogHeartbeat,
} from '../../types/security-watchdog.types';
import type { WatchdogAlertDetailData } from '../../types/watchdog-attack.types';
import type {
  WatchdogEvent,
  WatchdogExportFile,
  WatchdogHistoryItem,
  WatchdogInsights,
  WatchdogListPage,
  WatchdogQueryValue,
} from '../../types/watchdog-explorer.types';
import {
  normaliseWatchdogAlert,
  normaliseWatchdogAlertDetail,
  toWatchdogOutcomeWord,
} from '../../utilities/watchdog-alert-normalise.utility';
import { buildWatchdogQueryString } from '../../utilities/watchdog-explorer-query.utility';
import { resolveWatchdogExportFilename } from '../../utilities/watchdog-export.utility';
import { toWatchdogEnumValue, withWatchdogDomain } from '../../utilities/watchdog-wire.utility';

/**
 * apps/claw-security-watchdog's admin surface, reached through nginx at `/api/v1/admin/watchdog/*`
 * (ADR-274 amended): alerts, ack, heartbeats and actions. The service answers 401/403 itself for anyone
 * who is not an admin. Its words are lowercase ('db-postgres', 'high'); each call translates them to this
 * page's enums once, here.
 */
const BASE = '/admin/watchdog';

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
  const page = normaliseListPage(response.data);
  return {
    ...page,
    items: page.items.map((event) => ({
      ...event,
      outcome: toWatchdogOutcomeWord(event.outcome),
    })),
  };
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

/** `GET /admin/watchdog/alerts/search` — search, filters, sort, paging and facets over every alert. */
export async function searchWatchdogAlerts(
  query: Readonly<Record<string, WatchdogQueryValue>>,
): Promise<WatchdogListPage<WatchdogAlert>> {
  const response = await apiClient.get<Partial<WatchdogListPage<WatchdogAlert>>>(
    `${BASE}/alerts/search?${buildWatchdogQueryString(query)}`,
  );
  const page = normaliseListPage(response.data);
  return { ...page, items: page.items.map(normaliseWatchdogAlert) };
}

/** `GET /admin/watchdog/alerts/:id` — one alert with its evidence, guidance and context. */
export async function getWatchdogAlertDetail(id: string): Promise<WatchdogAlertDetailData> {
  const response = await apiClient.get<unknown>(`${BASE}/alerts/${encodeURIComponent(id)}`);
  return normaliseWatchdogAlertDetail(response.data);
}

/** `GET /admin/watchdog/actions/search` — what the auto-action pipeline did or would have done. */
export async function searchWatchdogActions(
  query: Readonly<Record<string, WatchdogQueryValue>>,
): Promise<WatchdogListPage<WatchdogAction>> {
  const response = await apiClient.get<Partial<WatchdogListPage<WatchdogAction>>>(
    `${BASE}/actions/search?${buildWatchdogQueryString(query)}`,
  );
  const page = normaliseListPage(response.data);
  return { ...page, items: page.items.map(withWatchdogDomain) as WatchdogAction[] };
}

/** `GET /admin/watchdog/export` — a file, fetched with the session header (never a token in a link). */
export async function downloadWatchdogExport(
  dataset: WatchdogExportDataset,
  format: WatchdogExportFormat,
  filters: Readonly<Record<string, WatchdogQueryValue>>,
): Promise<WatchdogExportFile> {
  const response = await apiClient.getDownload(
    `${BASE}/export?${buildWatchdogQueryString({ dataset, format, ...filters })}`,
  );
  return {
    blob: response.data,
    filename: resolveWatchdogExportFilename(
      response.headers['content-disposition'] ?? null,
      dataset,
      format,
    ),
    truncated: response.headers[WATCHDOG_EXPORT_TRUNCATED_HEADER] === 'true',
  };
}
