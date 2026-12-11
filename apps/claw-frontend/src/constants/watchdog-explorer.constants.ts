import { WatchdogAcknowledgedFilter } from '@/enums/watchdog-acknowledged-filter.enum';
import { WatchdogExplorerSeverity } from '@/enums/watchdog-explorer-severity.enum';
import { WatchdogExportFormat } from '@/enums/watchdog-export-format.enum';
import { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import { WatchdogHeartbeatView } from '@/enums/watchdog-heartbeat-view.enum';
import { WatchdogInsightsWindow } from '@/enums/watchdog-insights-window.enum';
import { WatchdogSortField } from '@/enums/watchdog-sort-field.enum';
import { WatchdogSortOrder } from '@/enums/watchdog-sort-order.enum';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import { WatchdogVerdict } from '@/enums/watchdog-verdict.enum';

import { ROUTES } from './routes.constants';

export const WATCHDOG_SEARCH_DEBOUNCE_MS = 300;
export const WATCHDOG_PAGE_SIZES: readonly number[] = [10, 25, 50, 100];
export const WATCHDOG_DEFAULT_PAGE_SIZE = 25;
export const WATCHDOG_EVIDENCE_MAX_CHARS = 4000;
export const WATCHDOG_INSIGHTS_POLL_MS = 60_000;
export const WATCHDOG_SEARCH_MAX_LENGTH = 200;
/** The service answers 400 past this page. */
export const WATCHDOG_MAX_PAGE = 10_000;
/** The service answers 400 for more search terms than this. */
export const WATCHDOG_MAX_SEARCH_TERMS = 10;
/** One search term as the service reads it: a quoted phrase (optionally negated or `field:`), or a word. */
export const WATCHDOG_SEARCH_TERM_PATTERN =
  /-?(?:(?:source|ip|kind|domain|severity|verdict|status|outcome):)?"[^"]*"?|\S+/giu;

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
  [WatchdogTableKind.ALERTS]: WatchdogSortField.CREATED_AT,
  [WatchdogTableKind.ACTIONS]: WatchdogSortField.CREATED_AT,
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
    WatchdogFilterField.VERDICT,
    WatchdogFilterField.OUTCOME,
  ],
  [WatchdogTableKind.HISTORY]: [
    WatchdogFilterField.SEVERITY,
    WatchdogFilterField.DOMAIN,
    WatchdogFilterField.STATE,
  ],
  [WatchdogTableKind.ALERTS]: [
    WatchdogFilterField.SEVERITY,
    WatchdogFilterField.STATUS,
    WatchdogFilterField.DOMAIN,
    WatchdogFilterField.VERDICT,
    WatchdogFilterField.OUTCOME,
  ],
  [WatchdogTableKind.ACTIONS]: [WatchdogFilterField.DOMAIN, WatchdogFilterField.OUTCOME],
};

/** Filters the service takes one value for; a list is answered with a 400. */
export const WATCHDOG_SINGLE_VALUE_FILTERS: readonly WatchdogFilterField[] = [
  WatchdogFilterField.SOURCE,
  WatchdogFilterField.KIND,
  WatchdogFilterField.STATE,
];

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
  [WatchdogTableKind.ALERTS]: [
    WatchdogSortField.CREATED_AT,
    WatchdogSortField.SEVERITY,
    WatchdogSortField.LAST_SEEN_AT,
  ],
  [WatchdogTableKind.ACTIONS]: [WatchdogSortField.CREATED_AT],
};

export const WATCHDOG_SORT_LABEL_KEYS: Readonly<Record<WatchdogSortField, string>> = {
  [WatchdogSortField.DETECTED_AT]: 'adminWatchdog.explorer.col.time',
  [WatchdogSortField.AT]: 'adminWatchdog.explorer.col.time',
  [WatchdogSortField.SEVERITY]: 'adminWatchdog.explorer.col.severity',
  [WatchdogSortField.DOMAIN]: 'adminWatchdog.explorer.col.domain',
  [WatchdogSortField.CREATED_AT]: 'adminWatchdog.explorer.col.time',
  [WatchdogSortField.LAST_SEEN_AT]: 'adminWatchdog.pages.alerts.lastSeen',
};

export const WATCHDOG_FACET_LABEL_KEYS: Readonly<Record<WatchdogFilterField, string>> = {
  [WatchdogFilterField.SEVERITY]: 'adminWatchdog.explorer.facet.severity',
  [WatchdogFilterField.DOMAIN]: 'adminWatchdog.explorer.facet.domain',
  [WatchdogFilterField.SOURCE]: 'adminWatchdog.explorer.facet.source',
  [WatchdogFilterField.KIND]: 'adminWatchdog.explorer.facet.kind',
  [WatchdogFilterField.STATE]: 'adminWatchdog.explorer.facet.state',
  [WatchdogFilterField.VERDICT]: 'adminWatchdog.pages.facet.verdict',
  [WatchdogFilterField.STATUS]: 'adminWatchdog.pages.facet.status',
  [WatchdogFilterField.OUTCOME]: 'adminWatchdog.pages.facet.outcome',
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
  // The bright warning token is about 2:1 on a light card.
  [WatchdogExplorerSeverity.MEDIUM]: 'bg-amber-700 dark:bg-warning',
  [WatchdogExplorerSeverity.HIGH]: 'bg-destructive/70',
  [WatchdogExplorerSeverity.CRITICAL]: 'bg-destructive',
};

/** The sub-routes of the watchdog page, in tab order. */
export const WATCHDOG_NAV_TABS: ReadonlyArray<{ href: string; labelKey: string }> = [
  { href: ROUTES.ADMIN_SECURITY_WATCHDOG, labelKey: 'adminWatchdog.pages.nav.overview' },
  { href: ROUTES.ADMIN_SECURITY_WATCHDOG_DASHBOARD, labelKey: 'adminWatchdog.dashboard.nav' },
  { href: ROUTES.ADMIN_SECURITY_WATCHDOG_ON_CALL, labelKey: 'adminWatchdog.operations.nav.onCall' },
  {
    href: ROUTES.ADMIN_SECURITY_WATCHDOG_POSTURE,
    labelKey: 'adminWatchdog.operations.nav.posture',
  },
  { href: ROUTES.ADMIN_SECURITY_WATCHDOG_SIGNALS, labelKey: 'adminWatchdog.signals.nav' },
  { href: ROUTES.ADMIN_SECURITY_WATCHDOG_ALERTS, labelKey: 'adminWatchdog.pages.nav.alerts' },
  { href: ROUTES.ADMIN_SECURITY_WATCHDOG_EVENTS, labelKey: 'adminWatchdog.pages.nav.events' },
  {
    href: ROUTES.ADMIN_SECURITY_WATCHDOG_HEARTBEATS,
    labelKey: 'adminWatchdog.pages.nav.heartbeats',
  },
  { href: ROUTES.ADMIN_SECURITY_WATCHDOG_INSIGHTS, labelKey: 'adminWatchdog.pages.nav.insights' },
  { href: ROUTES.ADMIN_SECURITY_WATCHDOG_ACTIONS, labelKey: 'adminWatchdog.pages.nav.actions' },
  { href: ROUTES.ADMIN_SECURITY_WATCHDOG_SUPPRESSIONS, labelKey: 'adminWatchdog.triage.nav' },
  { href: ROUTES.ADMIN_SECURITY_WATCHDOG_BLOCKS, labelKey: 'adminWatchdog.response.nav' },
  { href: ROUTES.ADMIN_SECURITY_WATCHDOG_AI, labelKey: 'adminWatchdog.ai.nav' },
];

export const WATCHDOG_VERDICT_ORDER: readonly WatchdogVerdict[] = Object.values(WatchdogVerdict);

export const WATCHDOG_VERDICT_LABEL_KEYS: Readonly<Record<WatchdogVerdict, string>> = {
  [WatchdogVerdict.INCIDENT]: 'adminWatchdog.pages.verdict.incident',
  [WatchdogVerdict.ATTACK]: 'adminWatchdog.pages.verdict.attack',
  [WatchdogVerdict.POSTURE]: 'adminWatchdog.pages.verdict.posture',
  [WatchdogVerdict.OPERATIONAL]: 'adminWatchdog.pages.verdict.operational',
  [WatchdogVerdict.ACTIVITY]: 'adminWatchdog.pages.verdict.activity',
};

export const WATCHDOG_ALERT_STATUS_LABEL_KEYS: Readonly<Record<string, string>> = {
  pending: 'adminWatchdog.pages.deliveryStatus.pending',
  emailed: 'adminWatchdog.pages.deliveryStatus.emailed',
  digesting: 'adminWatchdog.pages.deliveryStatus.digesting',
  digested: 'adminWatchdog.pages.deliveryStatus.digested',
  stored: 'adminWatchdog.pages.deliveryStatus.stored',
  'email-failed': 'adminWatchdog.pages.deliveryStatus.emailFailed',
};

export const WATCHDOG_ACKNOWLEDGED_LABEL_KEYS: Readonly<
  Record<WatchdogAcknowledgedFilter, string>
> = {
  [WatchdogAcknowledgedFilter.OPEN]: 'adminWatchdog.pages.alerts.ackOpen',
  [WatchdogAcknowledgedFilter.ACKNOWLEDGED]: 'adminWatchdog.pages.alerts.ackAcknowledged',
  [WatchdogAcknowledgedFilter.ALL]: 'adminWatchdog.pages.alerts.ackAll',
};

export const WATCHDOG_TABLE_EXPORT_FORMATS: readonly WatchdogExportFormat[] = [
  WatchdogExportFormat.CSV,
  WatchdogExportFormat.JSON,
];

export const WATCHDOG_EVENT_EXPORT_FORMATS: readonly WatchdogExportFormat[] = [
  ...WATCHDOG_TABLE_EXPORT_FORMATS,
  WatchdogExportFormat.CEF,
  WatchdogExportFormat.OCSF,
];

export const WATCHDOG_REPORT_EXPORT_FORMATS: readonly WatchdogExportFormat[] = [
  WatchdogExportFormat.MARKDOWN,
  WatchdogExportFormat.JSON,
];

export const WATCHDOG_EXPORT_LABEL_KEYS: Readonly<Record<WatchdogExportFormat, string>> = {
  [WatchdogExportFormat.CSV]: 'adminWatchdog.pages.export.csv',
  [WatchdogExportFormat.JSON]: 'adminWatchdog.pages.export.json',
  [WatchdogExportFormat.MARKDOWN]: 'adminWatchdog.pages.export.markdown',
  [WatchdogExportFormat.CEF]: 'adminWatchdog.operations.siemExport.cef',
  [WatchdogExportFormat.OCSF]: 'adminWatchdog.operations.siemExport.ocsf',
};

export const WATCHDOG_EXPORT_TRUNCATED_HEADER = 'x-watchdog-export-truncated';

export const WATCHDOG_WINDOW_MS: Readonly<Record<WatchdogInsightsWindow, number>> = {
  [WatchdogInsightsWindow.HOURS_24]: 24 * 60 * 60 * 1000,
  [WatchdogInsightsWindow.DAYS_7]: 7 * 24 * 60 * 60 * 1000,
  [WatchdogInsightsWindow.DAYS_30]: 30 * 24 * 60 * 60 * 1000,
};

export const WATCHDOG_REPORT_WINDOW_PARAM = 'report';

export const WATCHDOG_LIST_CLASSES = 'flex flex-col gap-2';
