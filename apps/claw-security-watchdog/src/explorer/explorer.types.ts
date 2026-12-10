import type {
  AlertSeverity,
  AlertStatus,
  WatchdogAlertSummary,
} from '../alerting/types/alerting.types';
import type { WatchdogActionSummary } from '../alerting/types/ports.types';
import type { AttackOutcome } from '../outcome/attack-outcome.constants';
import type { SeverityClass } from './severity.constants';
import type { Verdict } from './verdict.constants';

export type SortOrder = 'asc' | 'desc';
export type EventSortField = 'detectedAt' | 'severity';
export type HistorySortField = 'at' | 'domain' | 'severity';
export type HeartbeatState = 'active' | 'idle' | 'silenced';
export type InsightsWindow = '24h' | '7d' | '30d';

export interface FacetCount {
  value: string;
  count: number;
}

export interface EventsQuery {
  q: string | null;
  severity: SeverityClass[];
  verdict: Verdict[];
  outcome: AttackOutcome[];
  domain: string[];
  source: string | null;
  kind: string | null;
  category: 'threat' | 'monitoring-gap' | null;
  from: string | null;
  to: string | null;
  sort: EventSortField;
  order: SortOrder;
  page: number;
  pageSize: number;
}

export interface HistoryQuery {
  q: string | null;
  domain: string[];
  state: HeartbeatState | null;
  severity: SeverityClass[];
  from: Date | null;
  to: Date | null;
  sort: HistorySortField;
  order: SortOrder;
  page: number;
  pageSize: number;
}

export interface ExplorerEventItem {
  id: string;
  detectedAt: string;
  domain: string;
  source: string;
  kind: string | null;
  severity: SeverityClass;
  rawSeverity: string;
  verdict: Verdict;
  /** What the server answered, for events about one request; null for everything else. */
  outcome: AttackOutcome | null;
  summary: string;
  evidence: Record<string, unknown>;
}

export interface PagedResult<TItem, TFacets> {
  items: TItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  facets: TFacets;
}

export type EventsResult = PagedResult<
  ExplorerEventItem,
  {
    severity: FacetCount[];
    domain: FacetCount[];
    source: FacetCount[];
    kind: FacetCount[];
    verdict: FacetCount[];
    outcome: FacetCount[];
  }
>;

export interface HeartbeatHistoryItem {
  id: string;
  at: string;
  domain: string;
  state: HeartbeatState;
  reason: string | null;
  message: string;
  severity: SeverityClass;
}

export type HistoryResult = PagedResult<
  HeartbeatHistoryItem,
  { domain: FacetCount[]; state: FacetCount[]; severity: FacetCount[] }
>;

export type SeverityCounts = Record<SeverityClass, number>;

export interface InsightsBucket {
  bucketStart: string;
  count: number;
  bySeverity: SeverityCounts;
}

export interface InsightsAnomaly {
  bucketStart: string;
  count: number;
  expected: number;
  score: number;
}

export interface InsightsResult {
  window: InsightsWindow;
  totals: { events: number; bySeverity: SeverityCounts };
  timeline: InsightsBucket[];
  topSources: FacetCount[];
  topKinds: FacetCount[];
  topDomains: FacetCount[];
  anomalies: InsightsAnomaly[];
}

/** One row written to the heartbeat history. */
export interface HeartbeatHistoryRecord {
  at: Date;
  domain: string;
  state: HeartbeatState;
  reason: string | null;
  message: string;
  severity: SeverityClass;
  /** `change` = a state/reason change; `sample` = the 5-minute sample. */
  trigger: 'change' | 'sample';
}

/** What the HTTP handlers need; the Mongo class implements it, tests fake it. */
export interface ExplorerReaderPort {
  searchEvents(query: EventsQuery): Promise<EventsResult>;
  searchHistory(query: HistoryQuery): Promise<HistoryResult>;
  insights(window: InsightsWindow, now: Date): Promise<InsightsResult>;
}

export interface HeartbeatHistoryWriterPort {
  write(records: readonly HeartbeatHistoryRecord[]): Promise<void>;
}

export type AlertSortField = 'createdAt' | 'severity' | 'lastSeenAt';
export type AcknowledgedFilter = 'false' | 'true' | 'all';
export type ActionOutcome = WatchdogActionSummary['outcome'];
export type NoiseFilter = 'exclude' | 'only' | 'all';

export interface AlertsQuery {
  q: string | null;
  severity: AlertSeverity[];
  status: AlertStatus[];
  domain: string[];
  verdict: Verdict[];
  outcome: AttackOutcome[];
  acknowledged: AcknowledgedFilter;
  /** Campaigns where everything was refused at the edge: hidden (default), alone, or mixed in. */
  noise: NoiseFilter;
  /** `from`/`to` filter on `createdAt`. */
  from: Date | null;
  to: Date | null;
  sort: AlertSortField;
  order: SortOrder;
  page: number;
  pageSize: number;
}

export interface ActionsQuery {
  q: string | null;
  domain: string[];
  outcome: ActionOutcome[];
  from: Date | null;
  to: Date | null;
  order: SortOrder;
  page: number;
  pageSize: number;
}

export type AlertSearchItem = Omit<WatchdogAlertSummary, 'kind'> & {
  verdict: Verdict;
  kind: string | null;
};

export type AlertsResult = PagedResult<
  AlertSearchItem,
  {
    severity: FacetCount[];
    domain: FacetCount[];
    status: FacetCount[];
    verdict: FacetCount[];
    outcome: FacetCount[];
  }
>;

export type ActionsResult = PagedResult<
  WatchdogActionSummary,
  { domain: FacetCount[]; outcome: FacetCount[] }
>;

export interface ReportData {
  totals: {
    events: number;
    byVerdict: FacetCount[];
    bySeverity: FacetCount[];
    byDomain: FacetCount[];
    byKind: FacetCount[];
    byOutcome: FacetCount[];
  };
  topSources: FacetCount[];
  incidents: ExplorerEventItem[];
  topAttacks: ExplorerEventItem[];
  openAlerts: number;
}

export interface SearchReaderPort {
  searchAlerts(query: AlertsQuery): Promise<AlertsResult>;
  searchActions(query: ActionsQuery): Promise<ActionsResult>;
}

/** Unpaged reads for the export route: each returns at most `limit` rows. */
export interface ExportReaderPort {
  eventRows(query: EventsQuery, limit: number): Promise<ExplorerEventItem[]>;
  historyRows(query: HistoryQuery, limit: number): Promise<HeartbeatHistoryItem[]>;
  alertRows(query: AlertsQuery, limit: number): Promise<AlertSearchItem[]>;
  actionRows(query: ActionsQuery, limit: number): Promise<WatchdogActionSummary[]>;
  /** `query` carries only the range; the limits bound the incident and attack rows. */
  report(query: EventsQuery, incidentLimit: number, attackLimit: number): Promise<ReportData>;
}
