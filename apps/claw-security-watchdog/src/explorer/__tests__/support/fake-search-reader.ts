import type { AlertDetail, AlertDetailReaderPort } from '../../alert-detail';
import type {
  ActionsResult,
  AlertsResult,
  EventsQuery,
  ExplorerEventItem,
  ExportReaderPort,
  ReportData,
  SearchReaderPort,
} from '../../explorer.types';

export function fakeEvent(overrides: Partial<ExplorerEventItem>): ExplorerEventItem {
  return {
    id: 'e1',
    detectedAt: '2026-12-07T00:00:00.000Z',
    domain: 'log',
    source: '203.0.113.9',
    kind: 'probe-succeeded',
    severity: 'high',
    rawSeverity: 'confirmed-threat',
    verdict: 'incident',
    outcome: null,
    summary: 'a summary',
    evidence: {},
    ...overrides,
  };
}

export type FakeSearchReader = SearchReaderPort &
  ExportReaderPort &
  AlertDetailReaderPort & {
    calls: number;
    limits: number[];
    reportQuery: EventsQuery | null;
    detail: AlertDetail | null;
    detailIds: string[];
  };

export function fakeSearchReader(data: { events?: ExplorerEventItem[] } = {}): FakeSearchReader {
  const events = data.events ?? [fakeEvent({})];
  const count = <TValue>(value: TValue, limit?: number): Promise<TValue> => {
    reader.calls += 1;
    if (limit !== undefined) reader.limits.push(limit);
    return Promise.resolve(value);
  };
  const page = { items: [], total: 0, page: 1, pageSize: 25, totalPages: 0 };
  const alerts: AlertsResult = {
    ...page,
    facets: { severity: [], domain: [], status: [], verdict: [], outcome: [] },
  };
  const actions: ActionsResult = { ...page, facets: { domain: [], outcome: [] } };
  const report: ReportData = {
    totals: {
      events: events.length,
      byVerdict: [{ value: 'incident', count: events.length }],
      bySeverity: [],
      byDomain: [],
      byKind: [],
      byOutcome: [],
    },
    topSources: [],
    incidents: events,
    topAttacks: [],
    openAlerts: 3,
  };
  const reader: FakeSearchReader = {
    calls: 0,
    limits: [],
    reportQuery: null,
    detail: null,
    detailIds: [],
    alertDetail: (id) => {
      reader.detailIds.push(id);
      return count(reader.detail);
    },
    searchAlerts: () => count(alerts),
    searchActions: () => count(actions),
    eventRows: (_query, limit) => count(events, limit),
    historyRows: (_query, limit) => count([], limit),
    alertRows: (_query, limit) => count([], limit),
    actionRows: (_query, limit) => count([], limit),
    report: (query) => {
      reader.reportQuery = query;
      return count(report);
    },
  };
  return reader;
}
