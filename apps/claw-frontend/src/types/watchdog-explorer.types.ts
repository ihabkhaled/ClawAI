import type { ReactNode } from 'react';

import type { WatchdogAcknowledgedFilter } from '@/enums/watchdog-acknowledged-filter.enum';
import type { WatchdogExplorerSeverity } from '@/enums/watchdog-explorer-severity.enum';
import type { WatchdogExportDataset } from '@/enums/watchdog-export-dataset.enum';
import type { WatchdogExportFormat } from '@/enums/watchdog-export-format.enum';
import type { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import type { WatchdogHeartbeatView } from '@/enums/watchdog-heartbeat-view.enum';
import type { WatchdogInsightsWindow } from '@/enums/watchdog-insights-window.enum';
import type { WatchdogSortField } from '@/enums/watchdog-sort-field.enum';
import type { WatchdogSortOrder } from '@/enums/watchdog-sort-order.enum';
import type { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import type { WatchdogVerdict } from '@/enums/watchdog-verdict.enum';

import type { TranslateFunction } from './i18n.types';
import type {
  UseAdminWatchdogHeartbeatsResult,
  WatchdogAction,
  WatchdogAlert,
  WatchdogHeartbeatRow,
  WatchdogLoadError,
} from './security-watchdog.types';
import type {
  WatchdogAlertDetailController,
  WatchdogOutcomeSummary,
} from './watchdog-attack.types';
import type { WatchdogBulkAckController } from './watchdog-triage.types';

/** One facet value with the number of rows it would match (`facets` of the list endpoints). */
export type WatchdogFacetValue = { value: string; count: number };

export type WatchdogFacets = Partial<Record<WatchdogFilterField, WatchdogFacetValue[]>>;

/** One row of `GET /admin/watchdog/events`. `evidence` is defanged by the service; it is only ever shown as text. */
export type WatchdogEvent = {
  id: string;
  detectedAt: string;
  domain: string;
  source: string;
  /** Old events were stored without one. */
  kind: string | null;
  severity: string;
  rawSeverity?: string | null;
  summary: string;
  evidence: unknown;
  verdict?: string | null;
  /** What the server answered; absent when it was never recorded. */
  outcome?: string | null;
};

/** One row of `GET /admin/watchdog/heartbeats/history`. */
export type WatchdogHistoryItem = {
  id: string;
  at: string;
  domain: string;
  state: string;
  reason: string | null;
  message: string;
  severity: string;
};

export type WatchdogListPage<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  facets: WatchdogFacets;
};

export type WatchdogTableState = {
  q: string;
  filters: Record<WatchdogFilterField, string[]>;
  acknowledged: WatchdogAcknowledgedFilter;
  from: string;
  to: string;
  sort: WatchdogSortField;
  order: WatchdogSortOrder;
  page: number;
  pageSize: number;
};

export type WatchdogInsightsBucket = {
  bucketStart: string;
  count: number;
  bySeverity?: Partial<Record<WatchdogExplorerSeverity, number>>;
};

export type WatchdogInsightsAnomaly = {
  bucketStart: string;
  count: number;
  expected: number;
  score: number;
};

/** `GET /admin/watchdog/insights?window=`. */
export type WatchdogInsights = {
  window: WatchdogInsightsWindow;
  totals: { events: number; bySeverity: Record<WatchdogExplorerSeverity, number> };
  timeline: WatchdogInsightsBucket[];
  topSources: WatchdogFacetValue[];
  topKinds: WatchdogFacetValue[];
  topDomains: WatchdogFacetValue[];
  anomalies: WatchdogInsightsAnomaly[];
};

/** Query-string value: a string, a number or a list (sent comma-joined). Empty ones are dropped. */
export type WatchdogQueryValue = string | number | readonly string[] | undefined;

export type WatchdogUrlState = {
  state: WatchdogTableState;
  patch: (next: Partial<WatchdogTableState>) => void;
};

export type WatchdogTableControls = {
  searchText: string;
  onSearchText: (value: string) => void;
  toggleFilter: (field: WatchdogFilterField, value: string) => void;
  setRange: (range: { from?: string; to?: string }) => void;
  setAcknowledged: (value: WatchdogAcknowledgedFilter) => void;
  setSort: (field: WatchdogSortField) => void;
  setPage: (page: number) => void;
  setPageSize: (pageSize: number) => void;
  clear: () => void;
  hasActiveFilters: boolean;
};

export type WatchdogExportController = {
  isExporting: boolean;
  /** The last file came back cut short (`X-Watchdog-Export-Truncated: true`). */
  isTruncated: boolean;
  download: (format: WatchdogExportFormat) => void;
};

export type WatchdogExportFile = { blob: Blob; filename: string; truncated: boolean };

export type WatchdogExportRequest = {
  dataset: WatchdogExportDataset;
  /** Read at click time, so "last 24 hours" is measured from the click. */
  getFilters: () => Readonly<Record<string, WatchdogQueryValue>>;
};

export type WatchdogListTableOptions<T> = {
  kind: WatchdogTableKind;
  dataset: WatchdogExportDataset;
  queryKeyOf: (query: Record<string, WatchdogQueryValue>) => readonly unknown[];
  fetchPage: (query: Record<string, WatchdogQueryValue>) => Promise<WatchdogListPage<T>>;
  /** View-level parameters outside the table state; the list AND its export send them. */
  extraQuery?: Record<string, WatchdogQueryValue>;
  /** False while the view is not on screen, so its data is not fetched. */
  enabled?: boolean;
};

export type WatchdogTableView<T> = {
  kind: WatchdogTableKind;
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  facets: WatchdogFacets;
  state: WatchdogTableState;
  controls: WatchdogTableControls;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: WatchdogLoadError | null;
  retry: () => void;
  exporter: WatchdogExportController;
};

export type WatchdogInsightsView = {
  window: WatchdogInsightsWindow;
  setWindow: (window: WatchdogInsightsWindow) => void;
  data: WatchdogInsights | null;
  isLoading: boolean;
  isError: boolean;
  error: WatchdogLoadError | null;
  retry: () => void;
  applyFilter: (field: WatchdogFilterField, value: string) => void;
};

export type WatchdogHeartbeatViewState = {
  view: WatchdogHeartbeatView;
  setView: (view: WatchdogHeartbeatView) => void;
};

export type WatchdogEventsView = WatchdogTableView<WatchdogEvent> & {
  expandedId: string | null;
  toggleExpanded: (id: string) => void;
};

export type WatchdogAlertAckController = {
  acknowledgingId: string | null;
  onAcknowledge: (id: string) => void;
};

export type WatchdogAlertsView = WatchdogTableView<WatchdogAlert> &
  WatchdogAlertAckController & {
    expandedId: string | null;
    toggleExpanded: (id: string) => void;
    canAcknowledge: boolean;
    detail: WatchdogAlertDetailController;
    bulk: WatchdogBulkAckController;
  };

export type WatchdogActionsView = WatchdogTableView<WatchdogAction>;

export type WatchdogTableSectionProps = {
  title: string;
  description?: string;
  view: WatchdogTableView<unknown>;
  t: TranslateFunction;
  children: ReactNode;
  loadingLabel?: string;
  failedTitle?: string;
  emptyTitle?: string;
  emptyDescription?: string;
};

export type WatchdogTableToolbarProps = {
  view: WatchdogTableView<unknown>;
  t: TranslateFunction;
};

export type WatchdogTablePagerProps = {
  view: WatchdogTableView<unknown>;
  t: TranslateFunction;
};

export type WatchdogSeverityPillProps = {
  severity: string | null | undefined;
  t: TranslateFunction;
};

export type WatchdogSortHeaderProps = {
  label: string;
  field: WatchdogSortField;
  state: WatchdogTableState;
  onSort: (field: WatchdogSortField) => void;
  t: TranslateFunction;
};

export type WatchdogEventsTableProps = {
  view: WatchdogEventsView;
  t: TranslateFunction;
};

export type WatchdogHistoryTableProps = {
  view: WatchdogTableView<WatchdogHistoryItem>;
  t: TranslateFunction;
};

export type WatchdogEventRowProps = {
  event: WatchdogEvent;
  isExpanded: boolean;
  onToggle: (id: string) => void;
  t: TranslateFunction;
};

export type WatchdogCurrentHeartbeatsTableProps = {
  rows: WatchdogHeartbeatRow[];
  t: TranslateFunction;
};

export type WatchdogHeartbeatsSectionProps = {
  heartbeats: UseAdminWatchdogHeartbeatsResult;
  view: WatchdogHeartbeatViewState;
  history: WatchdogTableView<WatchdogHistoryItem>;
  t: TranslateFunction;
};

export type WatchdogInsightsPanelProps = { insights: WatchdogInsightsView; t: TranslateFunction };

export type WatchdogInsightsChartProps = { data: WatchdogInsights; t: TranslateFunction };

export type WatchdogTopListProps = {
  title: string;
  field: WatchdogFilterField;
  items: readonly WatchdogFacetValue[];
  onPick: (field: WatchdogFilterField, value: string) => void;
  t: TranslateFunction;
};

export type WatchdogVerdictCount = { verdict: WatchdogVerdict; count: number; href: string };

export type WatchdogOverviewController = {
  t: TranslateFunction;
  /** True while an old one-page link is being sent to its new route. */
  isRedirecting: boolean;
  heartbeats: UseAdminWatchdogHeartbeatsResult;
  openAlerts: { count: number | null; isError: boolean; retry: () => void };
  verdicts: {
    items: WatchdogVerdictCount[];
    isLoading: boolean;
    isError: boolean;
    error: WatchdogLoadError | null;
    retry: () => void;
  };
  outcomes: WatchdogOutcomeSummary;
  report: WatchdogExportController & {
    window: WatchdogInsightsWindow;
    setWindow: (window: WatchdogInsightsWindow) => void;
  };
};

export type WatchdogNavTab = { href: string; label: string; isCurrent: boolean };

export type WatchdogNavTabsProps = { tabs: readonly WatchdogNavTab[]; label: string };

export type WatchdogExportControlsProps = {
  exporter: WatchdogExportController;
  formats: readonly WatchdogExportFormat[];
  t: TranslateFunction;
};

export type WatchdogVerdictPillProps = {
  verdict: string | null | undefined;
  t: TranslateFunction;
};

export type WatchdogAlertsListProps = { view: WatchdogAlertsView; t: TranslateFunction };

export type WatchdogActionsListProps = { view: WatchdogActionsView; t: TranslateFunction };

export type WatchdogOverviewSectionProps = {
  overview: WatchdogOverviewController;
  t: TranslateFunction;
};

export type WatchdogUrlParams = {
  params: URLSearchParams;
  update: (mutate: (next: URLSearchParams) => void) => void;
};

export type WatchdogFacetFilterProps = {
  field: WatchdogFilterField;
  values: readonly WatchdogFacetValue[];
  selected: readonly string[];
  labelOf: (value: string) => string;
  onToggle: (field: WatchdogFilterField, value: string) => void;
  t: TranslateFunction;
};
