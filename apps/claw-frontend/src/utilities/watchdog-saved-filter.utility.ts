import { WATCHDOG_NOISE_PARAM } from '@/constants/watchdog-campaign.constants';
import {
  WATCHDOG_SAVED_FILTER_NAME_MAX_LENGTH,
  WATCHDOG_SAVED_FILTER_QUERY_MAX_LENGTH,
  WATCHDOG_SAVED_FILTERS_MAX,
  WATCHDOG_SAVED_FILTERS_STORAGE_PREFIX,
} from '@/constants/watchdog-saved-filter.constants';
import { WatchdogNoiseView } from '@/enums/watchdog-noise-view.enum';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import type { WatchdogSavedFilter } from '@/types/watchdog-saved-filter.types';

import { logger } from './logger.utility';
import {
  createWatchdogTableState,
  parseWatchdogTableState,
  writeWatchdogTableState,
} from './watchdog-explorer-url.utility';

function isSavedFilter(value: unknown): value is WatchdogSavedFilter {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { name, query } = value as Record<string, unknown>;
  return (
    typeof name === 'string' &&
    name !== '' &&
    name.length <= WATCHDOG_SAVED_FILTER_NAME_MAX_LENGTH &&
    typeof query === 'string' &&
    query.length <= WATCHDOG_SAVED_FILTER_QUERY_MAX_LENGTH
  );
}

function logStorageFailure(action: string, error: unknown): void {
  logger.warn({
    component: 'watchdog',
    action,
    message: 'saved filters storage failed',
    details: { error: error instanceof Error ? error.message : String(error) },
  });
}

/** The saved filters of one table; anything unreadable or hand-edited is dropped. */
export function readWatchdogSavedFilters(kind: WatchdogTableKind): WatchdogSavedFilter[] {
  try {
    const raw = window.localStorage.getItem(`${WATCHDOG_SAVED_FILTERS_STORAGE_PREFIX}.${kind}`);
    const parsed: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter(isSavedFilter).slice(0, WATCHDOG_SAVED_FILTERS_MAX)
      : [];
  } catch (error) {
    logStorageFailure('saved-filters-read', error);
    return [];
  }
}

/** False when the browser refused to store them. */
export function writeWatchdogSavedFilters(
  kind: WatchdogTableKind,
  items: readonly WatchdogSavedFilter[],
): boolean {
  try {
    window.localStorage.setItem(
      `${WATCHDOG_SAVED_FILTERS_STORAGE_PREFIX}.${kind}`,
      JSON.stringify(items),
    );
    return true;
  } catch (error) {
    logStorageFailure('saved-filters-write', error);
    return false;
  }
}

/** The filters and sort on screen as a query string. Page and page size are not part of a filter. */
export function captureWatchdogFilterQuery(
  params: URLSearchParams,
  kind: WatchdogTableKind,
): string {
  const query = new URLSearchParams();
  writeWatchdogTableState(query, kind, {
    ...parseWatchdogTableState(params, kind),
    page: 1,
    pageSize: createWatchdogTableState(kind).pageSize,
  });
  if (
    kind === WatchdogTableKind.ALERTS &&
    params.get(WATCHDOG_NOISE_PARAM) === WatchdogNoiseView.ONLY
  ) {
    query.set(WATCHDOG_NOISE_PARAM, WatchdogNoiseView.ONLY);
  }
  return query.toString();
}

/**
 * Replaces the table's filters in `params` with a saved query, starting at page 1 and keeping the page
 * size. The query goes through the URL parser, so a hand-edited value cannot set anything unknown.
 */
export function applyWatchdogFilterQuery(
  params: URLSearchParams,
  kind: WatchdogTableKind,
  query: string,
): void {
  const saved = new URLSearchParams(query);
  writeWatchdogTableState(params, kind, {
    ...parseWatchdogTableState(saved, kind),
    page: 1,
    pageSize: parseWatchdogTableState(params, kind).pageSize,
  });
  if (kind !== WatchdogTableKind.ALERTS) {
    return;
  }
  if (saved.get(WATCHDOG_NOISE_PARAM) === WatchdogNoiseView.ONLY) {
    params.set(WATCHDOG_NOISE_PARAM, WatchdogNoiseView.ONLY);
  } else {
    params.delete(WATCHDOG_NOISE_PARAM);
  }
}
