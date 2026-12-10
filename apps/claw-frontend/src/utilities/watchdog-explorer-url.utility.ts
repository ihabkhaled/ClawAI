import { ROUTES } from '@/constants/routes.constants';
import {
  WATCHDOG_DEFAULT_HEARTBEAT_VIEW,
  WATCHDOG_DEFAULT_INSIGHTS_WINDOW,
  WATCHDOG_DEFAULT_ORDER,
  WATCHDOG_DEFAULT_PAGE_SIZE,
  WATCHDOG_DEFAULT_SORT,
  WATCHDOG_HEARTBEAT_VIEW_PARAM,
  WATCHDOG_INSIGHTS_WINDOW_PARAM,
  WATCHDOG_INSIGHTS_WINDOWS,
  WATCHDOG_MAX_PAGE,
  WATCHDOG_PAGE_SIZES,
  WATCHDOG_REPORT_WINDOW_PARAM,
  WATCHDOG_SEARCH_MAX_LENGTH,
  WATCHDOG_SINGLE_VALUE_FILTERS,
  WATCHDOG_TABLE_FILTER_FIELDS,
  WATCHDOG_TABLE_SORT_FIELDS,
  WATCHDOG_WINDOW_MS,
} from '@/constants/watchdog-explorer.constants';
import { WatchdogAcknowledgedFilter } from '@/enums/watchdog-acknowledged-filter.enum';
import { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import { WatchdogHeartbeatView } from '@/enums/watchdog-heartbeat-view.enum';
import type { WatchdogInsightsWindow } from '@/enums/watchdog-insights-window.enum';
import { WatchdogSortOrder } from '@/enums/watchdog-sort-order.enum';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import type { WatchdogTableState } from '@/types/watchdog-explorer.types';

const SHORT_NAMES: Readonly<Record<WatchdogFilterField, string>> = {
  [WatchdogFilterField.SEVERITY]: 'sev',
  [WatchdogFilterField.DOMAIN]: 'dom',
  [WatchdogFilterField.SOURCE]: 'src',
  [WatchdogFilterField.KIND]: 'kind',
  [WatchdogFilterField.STATE]: 'state',
  [WatchdogFilterField.VERDICT]: 'verdict',
  [WatchdogFilterField.STATUS]: 'status',
  [WatchdogFilterField.OUTCOME]: 'out',
};

const ALL_FIELDS = Object.values(WatchdogFilterField);

function splitList(raw: string | null): string[] {
  if (raw === null) {
    return [];
  }
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');
}

function readPositiveInt(raw: string | null, fallback: number, max: number): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return Math.min(parsed, max);
}

function readDate(raw: string | null): string {
  // A day from the date inputs, or a full UTC instant from a "last 24 hours" link.
  if (raw === null) {
    return '';
  }
  const [day = '', time] = raw.split('T');
  const isDay = /^\d{4}-\d{2}-\d{2}$/.test(day);
  const isTime = time === undefined || !Number.isNaN(Date.parse(raw));
  return isDay && isTime ? raw : '';
}

export function createWatchdogTableState(kind: WatchdogTableKind): WatchdogTableState {
  return {
    q: '',
    filters: {
      severity: [],
      domain: [],
      source: [],
      kind: [],
      state: [],
      verdict: [],
      status: [],
      outcome: [],
    },
    acknowledged: WatchdogAcknowledgedFilter.OPEN,
    from: '',
    to: '',
    sort: WATCHDOG_DEFAULT_SORT[kind],
    order: WATCHDOG_DEFAULT_ORDER,
    page: 1,
    pageSize: WATCHDOG_DEFAULT_PAGE_SIZE,
  };
}

/** Reads one table's state out of the page URL; anything unreadable falls back to the default. */
export function parseWatchdogTableState(
  params: URLSearchParams,
  kind: WatchdogTableKind,
): WatchdogTableState {
  const base = createWatchdogTableState(kind);
  const get = (name: string): string | null => params.get(`${kind}_${name}`);
  const filters = { ...base.filters };
  for (const field of WATCHDOG_TABLE_FILTER_FIELDS[kind]) {
    const values = splitList(get(SHORT_NAMES[field]));
    filters[field] = WATCHDOG_SINGLE_VALUE_FILTERS.includes(field) ? values.slice(0, 1) : values;
  }
  const sort = WATCHDOG_TABLE_SORT_FIELDS[kind].find((field) => field === get('sort'));
  const pageSize = readPositiveInt(get('size'), base.pageSize, 100);
  return {
    q: (get('q') ?? '').slice(0, WATCHDOG_SEARCH_MAX_LENGTH),
    filters,
    acknowledged:
      Object.values(WatchdogAcknowledgedFilter).find((value) => value === get('ack')) ??
      base.acknowledged,
    from: readDate(get('from')),
    to: readDate(get('to')),
    sort: sort ?? base.sort,
    order: get('order') === WatchdogSortOrder.ASC ? WatchdogSortOrder.ASC : base.order,
    page: readPositiveInt(get('page'), 1, WATCHDOG_MAX_PAGE),
    pageSize: WATCHDOG_PAGE_SIZES.includes(pageSize) ? pageSize : base.pageSize,
  };
}

/** Writes one table's state into `params`, leaving defaults out so a clean URL means a clean view. */
export function writeWatchdogTableState(
  params: URLSearchParams,
  kind: WatchdogTableKind,
  state: WatchdogTableState,
): void {
  const base = createWatchdogTableState(kind);
  const set = (name: string, value: string | null): void => {
    const key = `${kind}_${name}`;
    if (value === null || value === '') {
      params.delete(key);
    } else {
      params.set(key, value);
    }
  };
  set('q', state.q === '' ? null : state.q);
  for (const field of ALL_FIELDS) {
    set(
      SHORT_NAMES[field],
      state.filters[field].length === 0 ? null : state.filters[field].join(','),
    );
  }
  set('ack', state.acknowledged === base.acknowledged ? null : state.acknowledged);
  set('from', state.from);
  set('to', state.to);
  set('sort', state.sort === base.sort ? null : state.sort);
  set('order', state.order === base.order ? null : state.order);
  set('page', state.page === 1 ? null : String(state.page));
  set('size', state.pageSize === base.pageSize ? null : String(state.pageSize));
}

export function parseWatchdogInsightsWindow(params: URLSearchParams): WatchdogInsightsWindow {
  const raw = params.get(WATCHDOG_INSIGHTS_WINDOW_PARAM);
  return (
    WATCHDOG_INSIGHTS_WINDOWS.find((window) => window === raw) ?? WATCHDOG_DEFAULT_INSIGHTS_WINDOW
  );
}

export function parseWatchdogHeartbeatView(params: URLSearchParams): WatchdogHeartbeatView {
  return params.get(WATCHDOG_HEARTBEAT_VIEW_PARAM) === WatchdogHeartbeatView.HISTORY
    ? WatchdogHeartbeatView.HISTORY
    : WATCHDOG_DEFAULT_HEARTBEAT_VIEW;
}

/**
 * Where a link to the old one-page watchdog (`/admin/security/watchdog?view=...&ev_...`) belongs now, or
 * null when the URL carries none of the old page's state and the overview should simply render.
 */
export function resolveWatchdogLegacyTarget(params: URLSearchParams): string | null {
  const keys = [...params.keys()];
  const view = params.get(WATCHDOG_HEARTBEAT_VIEW_PARAM);
  const to = (route: string): string => `${route}?${params.toString()}`;
  if (view === WatchdogHeartbeatView.HISTORY) {
    return to(ROUTES.ADMIN_SECURITY_WATCHDOG_HEARTBEATS);
  }
  if (keys.some((key) => key.startsWith(`${WatchdogTableKind.EVENTS}_`))) {
    return to(ROUTES.ADMIN_SECURITY_WATCHDOG_EVENTS);
  }
  if (keys.some((key) => key.startsWith(`${WatchdogTableKind.HISTORY}_`))) {
    const next = new URLSearchParams(params);
    next.set(WATCHDOG_HEARTBEAT_VIEW_PARAM, WatchdogHeartbeatView.HISTORY);
    return `${ROUTES.ADMIN_SECURITY_WATCHDOG_HEARTBEATS}?${next.toString()}`;
  }
  if (view !== null) {
    return to(ROUTES.ADMIN_SECURITY_WATCHDOG_HEARTBEATS);
  }
  return params.has(WATCHDOG_INSIGHTS_WINDOW_PARAM)
    ? to(ROUTES.ADMIN_SECURITY_WATCHDOG_INSIGHTS)
    : null;
}

/** The events route narrowed to one filter's values, from a given instant ('' = no start). */
export function buildWatchdogEventsLink(
  field: WatchdogFilterField,
  value: string | readonly string[],
  from: string,
): string {
  const params = new URLSearchParams();
  const state = createWatchdogTableState(WatchdogTableKind.EVENTS);
  writeWatchdogTableState(params, WatchdogTableKind.EVENTS, {
    ...state,
    filters: { ...state.filters, [field]: typeof value === 'string' ? [value] : [...value] },
    from,
  });
  return `${ROUTES.ADMIN_SECURITY_WATCHDOG_EVENTS}?${params.toString()}`;
}

export function parseWatchdogReportWindow(params: URLSearchParams): WatchdogInsightsWindow {
  const raw = params.get(WATCHDOG_REPORT_WINDOW_PARAM);
  return (
    WATCHDOG_INSIGHTS_WINDOWS.find((window) => window === raw) ?? WATCHDOG_DEFAULT_INSIGHTS_WINDOW
  );
}

/** The instant a "last N" window starts, as the ISO text the service expects. */
export function getWatchdogWindowStart(
  window: WatchdogInsightsWindow,
  now: number = Date.now(),
): string {
  return new Date(now - WATCHDOG_WINDOW_MS[window]).toISOString();
}
