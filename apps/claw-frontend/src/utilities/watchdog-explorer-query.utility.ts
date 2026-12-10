import {
  WATCHDOG_MAX_SEARCH_TERMS,
  WATCHDOG_SEARCH_TERM_PATTERN,
  WATCHDOG_SINGLE_VALUE_FILTERS,
  WATCHDOG_TABLE_FILTER_FIELDS,
} from '@/constants/watchdog-explorer.constants';
import { WatchdogAcknowledgedFilter } from '@/enums/watchdog-acknowledged-filter.enum';
import type { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import type { WatchdogQueryValue, WatchdogTableState } from '@/types/watchdog-explorer.types';

function joinWatchdogQueryValue(value: string | number | readonly string[]): string {
  if (typeof value === 'number') {
    return String(value);
  }
  return typeof value === 'string' ? value : value.join(',');
}

/** `a=1&b=x%2Cy`; empty strings, empty lists and undefined are dropped, lists are comma-joined. */
export function buildWatchdogQueryString(
  values: Readonly<Record<string, WatchdogQueryValue>>,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) {
      continue;
    }
    const text = joinWatchdogQueryValue(value);
    if (text !== '') {
      params.set(key, text);
    }
  }
  return params.toString();
}

/** A `from`/`to` day as the ISO instant the service expects (start/end of day, UTC); an instant passes. */
export function watchdogDayToIso(day: string, endOfDay: boolean): string | undefined {
  if (day === '') {
    return undefined;
  }
  if (day.includes('T')) {
    return day;
  }
  return `${day}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`;
}

/** Cuts a search after the last term the service accepts; quoted phrases count once. */
export function capWatchdogSearchTerms(text: string): string {
  const terms = [...text.matchAll(WATCHDOG_SEARCH_TERM_PATTERN)].filter(
    (match) => match[0] !== '""' && match[0] !== '-""',
  );
  const last = terms[WATCHDOG_MAX_SEARCH_TERMS - 1];
  return terms.length > WATCHDOG_MAX_SEARCH_TERMS && last !== undefined
    ? text.slice(0, last.index + last[0].length)
    : text;
}

/** The `GET .../events` and `.../heartbeats/history` query a table state asks for. */
export function buildWatchdogListQuery(
  state: WatchdogTableState,
  fields: readonly WatchdogFilterField[],
): Record<string, WatchdogQueryValue> {
  const query: Record<string, WatchdogQueryValue> = {
    q: capWatchdogSearchTerms(state.q.trim()),
    from: watchdogDayToIso(state.from, false),
    to: watchdogDayToIso(state.to, true),
    sort: state.sort,
    order: state.order,
    page: state.page,
    pageSize: state.pageSize,
  };
  for (const field of fields) {
    query[field] = state.filters[field];
  }
  return query;
}

/** The query of one list view: alerts add `acknowledged`; actions are sorted by time only, so no `sort`. */
export function buildWatchdogTableQuery(
  kind: WatchdogTableKind,
  state: WatchdogTableState,
): Record<string, WatchdogQueryValue> {
  const query = buildWatchdogListQuery(state, WATCHDOG_TABLE_FILTER_FIELDS[kind]);
  if (kind === WatchdogTableKind.ACTIONS) {
    return omitWatchdogQueryKeys(query, ['sort']);
  }
  return kind === WatchdogTableKind.ALERTS ? { ...query, acknowledged: state.acknowledged } : query;
}

export function omitWatchdogQueryKeys(
  query: Readonly<Record<string, WatchdogQueryValue>>,
  keys: readonly string[],
): Record<string, WatchdogQueryValue> {
  return Object.fromEntries(Object.entries(query).filter(([key]) => !keys.includes(key)));
}

/** An export covers every matching row, so paging is dropped from the list query. */
export function toWatchdogExportQuery(
  query: Readonly<Record<string, WatchdogQueryValue>>,
): Record<string, WatchdogQueryValue> {
  return omitWatchdogQueryKeys(query, ['page', 'pageSize']);
}

export function hasWatchdogActiveFilters(state: WatchdogTableState): boolean {
  return (
    state.q !== '' ||
    state.from !== '' ||
    state.to !== '' ||
    state.acknowledged !== WatchdogAcknowledgedFilter.OPEN ||
    Object.values(state.filters).some((values) => values.length > 0)
  );
}

/** Ticks or unticks one value; a single-value filter swaps the old choice for the new one. */
export function toggleWatchdogFilterValue(
  field: WatchdogFilterField,
  values: readonly string[],
  value: string,
): string[] {
  if (values.includes(value)) {
    return values.filter((entry) => entry !== value);
  }
  return WATCHDOG_SINGLE_VALUE_FILTERS.includes(field) ? [value] : [...values, value];
}

/** "11–20 of 134"; 0 rows reads as "0–0 of 0". */
export function getWatchdogPageRange(
  page: number,
  pageSize: number,
  total: number,
): { from: number; to: number } {
  if (total <= 0) {
    return { from: 0, to: 0 };
  }
  const from = (page - 1) * pageSize + 1;
  return { from, to: Math.min(total, page * pageSize) };
}
