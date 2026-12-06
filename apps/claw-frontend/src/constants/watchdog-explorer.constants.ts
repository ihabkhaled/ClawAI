import { WatchdogExplorerSeverity } from '@/enums/watchdog-explorer-severity.enum';
import { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import { WatchdogHeartbeatView } from '@/enums/watchdog-heartbeat-view.enum';
import { WatchdogInsightsWindow } from '@/enums/watchdog-insights-window.enum';
import { WatchdogSortField } from '@/enums/watchdog-sort-field.enum';
import { WatchdogSortOrder } from '@/enums/watchdog-sort-order.enum';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';

export const WATCHDOG_SEARCH_DEBOUNCE_MS = 300;
export const WATCHDOG_PAGE_SIZES: readonly number[] = [10, 25, 50, 100];
export const WATCHDOG_DEFAULT_PAGE_SIZE = 25;
export const WATCHDOG_EVIDENCE_MAX_CHARS = 4000;
export const WATCHDOG_INSIGHTS_POLL_MS = 60_000;
export const WATCHDOG_SEARCH_MAX_LENGTH = 200;
export const WATCHDOG_MAX_PAGE = 100_000;

export const WATCHDOG_SEVERITY_ORDER: readonly WatchdogExplorerSeverity[] = [
  WatchdogExplorerSeverity.LOW,
  WatchdogExplorerSeverity.MEDIUM,
  WatchdogExplorerSeverity.HIGH,
  WatchdogExplorerSeverity.CRITICAL,
];

export const WATCHDOG_STATE_VALUES: readonly string[] = ['active', 'idle', 'silenced'];

export const WATCHDOG_INSIGHTS_WINDOWS: readonly WatchdogInsightsWindow[] = [
  WatchdogInsightsWindow.HOURS_24,
  WatchdogInsightsWindow.DAYS_7,
  WatchdogInsightsWindow.DAYS_30,
];

export const WATCHDOG_INSIGHTS_WINDOW_LABEL_KEYS: Readonly<Record<WatchdogInsightsWindow, string>> =
  {
    [WatchdogInsightsWindow.HOURS_24]: 'adminWatchdog.explorer.insights.h24',
    [WatchdogInsightsWindow.DAYS_7]: 'adminWatchdog.explorer.insights.d7',
    [WatchdogInsightsWindow.DAYS_30]: 'adminWatchdog.explorer.insights.d30',
  };

export const WATCHDOG_INSIGHTS_WINDOW_PARAM = 'win';
export const WATCHDOG_HEARTBEAT_VIEW_PARAM = 'view';
export const WATCHDOG_DEFAULT_HEARTBEAT_VIEW = WatchdogHeartbeatView.CURRENT;
export const WATCHDOG_DEFAULT_INSIGHTS_WINDOW = WatchdogInsightsWindow.HOURS_24;

/** The sort a table starts with, per table. */
export const WATCHDOG_DEFAULT_SORT: Readonly<Record<WatchdogTableKind, WatchdogSortField>> = {
  [WatchdogTableKind.EVENTS]: WatchdogSortField.DETECTED_AT,
  [WatchdogTableKind.HISTORY]: WatchdogSortField.AT,
};

export const WATCHDOG_DEFAULT_ORDER = WatchdogSortOrder.DESC;

/** Which filters each table offers, in display order. */
export const WATCHDOG_TABLE_FILTER_FIELDS: Readonly<
  Record<WatchdogTableKind, readonly WatchdogFilterField[]>
> = {
  [WatchdogTableKind.EVENTS]: [
    WatchdogFilterField.SEVERITY,
    WatchdogFilterField.DOMAIN,
    WatchdogFilterField.SOURCE,
    WatchdogFilterField.KIND,
  ],
  [WatchdogTableKind.HISTORY]: [
    WatchdogFilterField.SEVERITY,
    WatchdogFilterField.DOMAIN,
    WatchdogFilterField.STATE,
  ],
};

/** Sort columns each table offers, in display order. */
export const WATCHDOG_TABLE_SORT_FIELDS: Readonly<
  Record<WatchdogTableKind, readonly WatchdogSortField[]>
> = {
  [WatchdogTableKind.EVENTS]: [WatchdogSortField.DETECTED_AT, WatchdogSortField.SEVERITY],
  [WatchdogTableKind.HISTORY]: [
    WatchdogSortField.AT,
    WatchdogSortField.DOMAIN,
    WatchdogSortField.SEVERITY,
  ],
};

export const WATCHDOG_SORT_LABEL_KEYS: Readonly<Record<WatchdogSortField, string>> = {
  [WatchdogSortField.DETECTED_AT]: 'adminWatchdog.explorer.col.time',
  [WatchdogSortField.AT]: 'adminWatchdog.explorer.col.time',
  [WatchdogSortField.SEVERITY]: 'adminWatchdog.explorer.col.severity',
  [WatchdogSortField.DOMAIN]: 'adminWatchdog.explorer.col.domain',
};

export const WATCHDOG_FACET_LABEL_KEYS: Readonly<Record<WatchdogFilterField, string>> = {
  [WatchdogFilterField.SEVERITY]: 'adminWatchdog.explorer.facet.severity',
  [WatchdogFilterField.DOMAIN]: 'adminWatchdog.explorer.facet.domain',
  [WatchdogFilterField.SOURCE]: 'adminWatchdog.explorer.facet.source',
  [WatchdogFilterField.KIND]: 'adminWatchdog.explorer.facet.kind',
  [WatchdogFilterField.STATE]: 'adminWatchdog.explorer.facet.state',
};

export const WATCHDOG_SEVERITY_LABEL_KEYS: Readonly<Record<WatchdogExplorerSeverity, string>> = {
  [WatchdogExplorerSeverity.LOW]: 'adminWatchdog.explorer.severity.low',
  [WatchdogExplorerSeverity.MEDIUM]: 'adminWatchdog.explorer.severity.medium',
  [WatchdogExplorerSeverity.HIGH]: 'adminWatchdog.explorer.severity.high',
  [WatchdogExplorerSeverity.CRITICAL]: 'adminWatchdog.explorer.severity.critical',
};

export const WATCHDOG_STATE_LABEL_KEYS: Readonly<Record<string, string>> = {
  active: 'adminWatchdog.explorer.state.active',
  idle: 'adminWatchdog.explorer.state.idle',
  silenced: 'adminWatchdog.explorer.state.silenced',
};

export const WATCHDOG_ACTION_SOURCE_LABEL_KEYS: Readonly<Record<string, string>> = {
  'auto-action': 'adminWatchdog.explorer.actions.sourceName.autoAction',
  fail2ban: 'adminWatchdog.explorer.actions.sourceName.fail2ban',
  host: 'adminWatchdog.explorer.actions.sourceName.host',
};

/** Card layout on touch/narrow screens, table above it (`touch:` also matches a phone in landscape). */
export const WATCHDOG_TABLE_CLASSES = {
  table: 'touch:block w-full text-start text-sm',
  head: 'touch:sr-only',
  body: 'touch:flex touch:flex-col touch:gap-2',
  row: 'border-border touch:block touch:rounded-lg touch:border touch:bg-card touch:p-3 border-b',
  cell: 'touch:flex touch:gap-2 touch:px-0 touch:py-1 touch:before:content-[attr(data-label)] touch:before:text-muted-foreground touch:before:w-28 touch:before:shrink-0 touch:before:text-xs touch:before:font-semibold px-3 py-2 align-top',
  detailRow: 'border-border touch:block touch:px-3 touch:pb-3 border-b',
  detailCell: 'touch:block px-3 pb-3',
} as const;

export const WATCHDOG_SEGMENT_CLASSES: Readonly<Record<WatchdogExplorerSeverity, string>> = {
  [WatchdogExplorerSeverity.LOW]: 'bg-info',
  [WatchdogExplorerSeverity.MEDIUM]: 'bg-warning',
  [WatchdogExplorerSeverity.HIGH]: 'bg-destructive/70',
  [WatchdogExplorerSeverity.CRITICAL]: 'bg-destructive',
};
