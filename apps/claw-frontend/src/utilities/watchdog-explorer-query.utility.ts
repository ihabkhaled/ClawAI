import type { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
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

/** A `from`/`to` day as the ISO instant the service expects (start of the day, end of the day, UTC). */
export function watchdogDayToIso(day: string, endOfDay: boolean): string | undefined {
  if (day === '') {
    return undefined;
  }
  return `${day}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`;
}

/** The `GET .../events` and `.../heartbeats/history` query a table state asks for. */
export function buildWatchdogListQuery(
  state: WatchdogTableState,
  fields: readonly WatchdogFilterField[],
): Record<string, WatchdogQueryValue> {
  const query: Record<string, WatchdogQueryValue> = {
    q: state.q.trim(),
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

export function hasWatchdogActiveFilters(state: WatchdogTableState): boolean {
  return (
    state.q !== '' ||
    state.from !== '' ||
    state.to !== '' ||
    Object.values(state.filters).some((values) => values.length > 0)
  );
}

export function toggleWatchdogFilterValue(values: readonly string[], value: string): string[] {
  return values.includes(value) ? values.filter((entry) => entry !== value) : [...values, value];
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
