import { vi } from 'vitest';

import { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import { WatchdogInsightsWindow } from '@/enums/watchdog-insights-window.enum';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import type {
  WatchdogEvent,
  WatchdogEventsView,
  WatchdogExportController,
  WatchdogHistoryItem,
  WatchdogInsights,
  WatchdogInsightsView,
  WatchdogTableControls,
  WatchdogTableView,
} from '@/types/watchdog-explorer.types';
import { createWatchdogTableState } from '@/utilities/watchdog-explorer-url.utility';

/** A translator that echoes the key and its parameters, so a test reads the key a component asked for. */
export function echoT(key: string, params?: Record<string, string | number>): string {
  return params ? `${key}|${Object.values(params).join('|')}` : key;
}

export function makeControls(
  overrides: Partial<WatchdogTableControls> = {},
): WatchdogTableControls {
  return {
    searchText: '',
    onSearchText: vi.fn(),
    toggleFilter: vi.fn(),
    setRange: vi.fn(),
    setAcknowledged: vi.fn(),
    setSort: vi.fn(),
    setPage: vi.fn(),
    setPageSize: vi.fn(),
    clear: vi.fn(),
    hasActiveFilters: false,
    ...overrides,
  };
}

export function makeExporter(
  overrides: Partial<WatchdogExportController> = {},
): WatchdogExportController {
  return { isExporting: false, isTruncated: false, download: vi.fn(), ...overrides };
}

export const sampleEvent: WatchdogEvent = {
  id: 'ev-1',
  detectedAt: '2026-12-06T10:00:00.000Z',
  domain: 'network',
  source: '1.2.3.4',
  kind: 'fail2ban-ban',
  severity: 'low',
  summary: 'fail2ban banned 1.2.3.4 in jail claw-nginx-scan',
  verdict: 'attack',
  evidence: { jail: 'claw-nginx-scan', note: '<script>alert(1)</script>' },
};

export const sampleHistory: WatchdogHistoryItem = {
  id: 'hb-1',
  at: '2026-12-06T10:05:00.000Z',
  domain: 'db-postgres',
  state: 'idle',
  reason: 'heartbeat-stale',
  message: 'Stopped reporting.',
  severity: 'medium',
};

function baseView<T>(rows: T[], kind: WatchdogTableKind): WatchdogTableView<T> {
  return {
    kind,
    rows,
    total: rows.length,
    page: 1,
    pageSize: 25,
    totalPages: 1,
    facets: {
      [WatchdogFilterField.SEVERITY]: [
        { value: 'low', count: 3 },
        { value: 'high', count: 1 },
      ],
      [WatchdogFilterField.SOURCE]: [{ value: '1.2.3.4', count: 3 }],
    },
    state: createWatchdogTableState(kind),
    controls: makeControls(),
    isLoading: false,
    isFetching: false,
    isError: false,
    error: null,
    retry: vi.fn(),
    exporter: makeExporter(),
  };
}

export function makeEventsView(overrides: Partial<WatchdogEventsView> = {}): WatchdogEventsView {
  return {
    ...baseView([sampleEvent], WatchdogTableKind.EVENTS),
    expandedId: null,
    toggleExpanded: vi.fn(),
    ...overrides,
  };
}

export function makeHistoryView(
  overrides: Partial<WatchdogTableView<WatchdogHistoryItem>> = {},
): WatchdogTableView<WatchdogHistoryItem> {
  return { ...baseView([sampleHistory], WatchdogTableKind.HISTORY), ...overrides };
}

export const sampleInsights: WatchdogInsights = {
  window: WatchdogInsightsWindow.HOURS_24,
  totals: { events: 4, bySeverity: { low: 3, medium: 0, high: 1, critical: 0 } },
  timeline: [
    { bucketStart: '2026-12-06T09:00:00.000Z', count: 1 },
    { bucketStart: '2026-12-06T10:00:00.000Z', count: 3, bySeverity: { low: 3 } },
  ],
  topSources: [{ value: '1.2.3.4', count: 3 }],
  topKinds: [{ value: 'fail2ban-ban', count: 3 }],
  topDomains: [{ value: 'network', count: 4 }],
  anomalies: [{ bucketStart: '2026-12-06T10:00:00.000Z', count: 3, expected: 0.4, score: 3.4 }],
};

export function makeInsightsView(
  overrides: Partial<WatchdogInsightsView> = {},
): WatchdogInsightsView {
  return {
    window: WatchdogInsightsWindow.HOURS_24,
    setWindow: vi.fn(),
    data: sampleInsights,
    isLoading: false,
    isError: false,
    error: null,
    retry: vi.fn(),
    applyFilter: vi.fn(),
    ...overrides,
  };
}
