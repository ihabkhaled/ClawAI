import type { ReactNode } from 'react';

import type { WatchdogExplorerSeverity } from '@/enums/watchdog-explorer-severity.enum';
import type { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import type { WatchdogHeartbeatView } from '@/enums/watchdog-heartbeat-view.enum';
import type { WatchdogInsightsWindow } from '@/enums/watchdog-insights-window.enum';
import type { WatchdogSortField } from '@/enums/watchdog-sort-field.enum';
import type { WatchdogSortOrder } from '@/enums/watchdog-sort-order.enum';
import type { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';

import type { TranslateFunction } from './i18n.types';
import type {
  UseAdminWatchdogActionsResult,
  UseAdminWatchdogAlertsResult,
  UseAdminWatchdogHeartbeatsResult,
  WatchdogHeartbeatRow,
  WatchdogLoadError,
} from './security-watchdog.types';

/** One facet value with the number of rows it would match (`facets` of the list endpoints). */
export type WatchdogFacetValue = { value: string; count: number };

export type WatchdogFacets = Partial<Record<WatchdogFilterField, WatchdogFacetValue[]>>;

/** One row of `GET /admin/watchdog/events`. `evidence` is defanged by the service; it is only ever shown as text. */
export type WatchdogEvent = {
  id: string;
  detectedAt: string;
  domain: string;
  source: string;
  kind: string;
  severity: string;
  rawSeverity?: string | null;
  summary: string;
  evidence: unknown;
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
  setSort: (field: WatchdogSortField) => void;
  setPage: (page: number) => void;
  setPageSize: (pageSize: number) => void;
  clear: () => void;
  hasActiveFilters: boolean;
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

export type WatchdogExplorerController = {
  heartbeatView: WatchdogHeartbeatViewState;
  history: WatchdogTableView<WatchdogHistoryItem>;
  events: WatchdogEventsView;
  insights: WatchdogInsightsView;
};

export type WatchdogTableSectionProps = {
  title: string;
  description?: string;
  view: WatchdogTableView<unknown>;
  t: TranslateFunction;
  children: ReactNode;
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

export type UseAdminSecurityWatchdogPageResult = {
  t: TranslateFunction;
  canAcknowledge: boolean;
  alerts: UseAdminWatchdogAlertsResult;
  heartbeats: UseAdminWatchdogHeartbeatsResult;
  actions: UseAdminWatchdogActionsResult;
  explorer: WatchdogExplorerController;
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
