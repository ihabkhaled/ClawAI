import type { SeverityClass } from './severity.constants';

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
  { severity: FacetCount[]; domain: FacetCount[]; source: FacetCount[]; kind: FacetCount[] }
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
