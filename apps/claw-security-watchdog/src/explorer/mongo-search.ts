import type { Document } from 'mongodb';
import { WATCHDOG_ALERTS_OWN_COLLECTION } from '../alerting/constants/alerting.constants';
import { toActionSummary } from '../alerting/mongo/watchdog-dashboard-reader';
import type { WatchdogAlertRecordDocument } from '../alerting/types/alerting.types';
import type { WatchdogActionSummary } from '../alerting/types/ports.types';
import { toAlertSummary } from '../alerting/utilities/alert-record-mapper.utility';
import type { AutoActionAuditRecord } from '../auto-action/watchdog-actions-repository';
import {
  getDatabase,
  getWatchdogActionsCollection,
  getWatchdogEventsCollection,
} from '../shared/mongo-client';
import { buildActionRowsPipeline, buildActionsPipeline } from './actions-query';
import {
  ALERT_CONTEXT_BAN_CAP,
  ALERT_CONTEXT_COUNT_CAP,
  ALERT_CONTEXT_WINDOW_HOURS,
  ALERT_TIMELINE_CAP,
  assembleAlertDetail,
  readProbeFamily,
  toTimelineEntry,
  type AlertDetail,
  type AlertDetailReaderPort,
} from './alert-detail';
import {
  buildAlertByIdPipeline,
  buildAlertRowsPipeline,
  buildAlertsPipeline,
} from './alerts-query';
import { buildEventsRowsPipeline, buildReportTotalsPipeline } from './events-query';
import { buildHistoryRowsPipeline } from './history-query';
import {
  ensureExplorerIndexes,
  facetList,
  findTextMatchedIds,
  getHistoryCollection,
  toHistoryItem,
  type FacetPage,
  type HistoryDocument,
} from './mongo-explorer';
import type {
  ActionsQuery,
  ActionsResult,
  AlertSearchItem,
  AlertsQuery,
  AlertsResult,
  EventsQuery,
  ExplorerEventItem,
  ExportReaderPort,
  HeartbeatHistoryItem,
  HistoryQuery,
  ReportData,
  SearchReaderPort,
} from './explorer.types';
import type { Verdict } from './verdict.constants';

type AlertRow = WatchdogAlertRecordDocument & {
  _verdict: Verdict;
  _kind: string | null;
  _probeFamily?: unknown;
};

const QUERY_OPTIONS = { maxTimeMS: 15_000 };
/** Exports sort more rows than a page does, so they may spill to disk and run longer. */
const EXPORT_OPTIONS = { maxTimeMS: 60_000, allowDiskUse: true };

function toAlertItem(row: AlertRow): AlertSearchItem {
  const { probeFamily } = readProbeFamily(row._probeFamily);
  return {
    ...(probeFamily === undefined ? {} : { evidence: { probeFamily } }),
    ...toAlertSummary(row),
    verdict: row._verdict,
    kind: row._kind ?? null,
  };
}

async function aggregateAlerts<TRow extends Document>(
  pipeline: Document[],
  options: typeof QUERY_OPTIONS,
): Promise<TRow[]> {
  await ensureExplorerIndexes();
  const database = await getDatabase();
  return database
    .collection(WATCHDOG_ALERTS_OWN_COLLECTION)
    .aggregate<TRow>(pipeline, options)
    .toArray();
}

async function aggregateActions<TRow extends Document>(
  pipeline: Document[],
  options: typeof QUERY_OPTIONS,
): Promise<TRow[]> {
  await ensureExplorerIndexes();
  const actions = await getWatchdogActionsCollection();
  return actions.aggregate<TRow>(pipeline, options).toArray();
}

async function aggregateEvents<TRow extends Document>(pipeline: Document[]): Promise<TRow[]> {
  const events = await getWatchdogEventsCollection();
  return events.aggregate<TRow>(pipeline, EXPORT_OPTIONS).toArray();
}

/** Alerts and actions search, plus the unpaged reads behind the export route. Read-only. */
export class MongoSearchReader
  implements SearchReaderPort, ExportReaderPort, AlertDetailReaderPort
{
  async alertDetail(id: string, now: Date): Promise<AlertDetail | null> {
    const [row] = await aggregateAlerts<AlertRow>(buildAlertByIdPipeline(id), QUERY_OPTIONS);
    if (row === undefined) return null;
    const since = new Date(now.getTime() - ALERT_CONTEXT_WINDOW_HOURS * 3_600_000);
    const events = await getWatchdogEventsCollection();
    const last = await events.findOne({ id: row.lastEventId ?? '' }, QUERY_OPTIONS);
    const counted = { limit: ALERT_CONTEXT_COUNT_CAP, ...QUERY_OPTIONS };
    const source = row.source;
    const alerts = (await getDatabase()).collection(WATCHDOG_ALERTS_OWN_COLLECTION);
    const bans =
      source === null
        ? []
        : await events
            .find(
              {
                source,
                'rawEvidence.kind': 'fail2ban-ban',
                detectedAt: { $gte: since.toISOString() },
              },
              QUERY_OPTIONS,
            )
            .sort({ detectedAt: -1 })
            .limit(ALERT_CONTEXT_BAN_CAP)
            .toArray();
    // Everything else the watchdog saw from this source, so the admin reads it, not only counts it.
    const timeline =
      source === null
        ? []
        : (
            await aggregateEvents<ExplorerEventItem>(
              buildEventsRowsPipeline(
                {
                  q: null,
                  severity: [],
                  verdict: [],
                  outcome: [],
                  domain: [],
                  source,
                  kind: null,
                  category: null,
                  from: since.toISOString(),
                  to: null,
                  sort: 'detectedAt',
                  order: 'desc',
                  page: 1,
                  pageSize: ALERT_TIMELINE_CAP,
                },
                ALERT_TIMELINE_CAP,
              ),
            )
          ).map(toTimelineEntry);
    return assembleAlertDetail(
      toAlertItem(row),
      last?.['rawEvidence'],
      {
        relatedAlerts:
          source === null
            ? 0
            : await alerts.countDocuments(
                { source, _id: { $ne: row._id as never }, lastSeenAt: { $gte: since } },
                counted,
              ),
        relatedEvents:
          source === null
            ? 0
            : await events.countDocuments(
                { source, detectedAt: { $gte: since.toISOString() } },
                counted,
              ),
        bans: bans.map((ban) => ({
          at: String(ban['detectedAt']),
          jail: String((ban['rawEvidence'] as { jail?: unknown } | undefined)?.jail ?? ''),
        })),
      },
      timeline,
    );
  }

  async searchAlerts(query: AlertsQuery): Promise<AlertsResult> {
    const [page] = await aggregateAlerts<FacetPage<AlertRow>>(
      buildAlertsPipeline(query),
      QUERY_OPTIONS,
    );
    const total = page?.total[0]?.n ?? 0;
    return {
      items: (page?.items ?? []).map(toAlertItem),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.ceil(total / query.pageSize),
      facets: {
        severity: page ? facetList(page, 'severity') : [],
        domain: page ? facetList(page, 'domain') : [],
        status: page ? facetList(page, 'status') : [],
        verdict: page ? facetList(page, 'verdict') : [],
        outcome: page ? facetList(page, 'outcome') : [],
      },
    };
  }

  async searchActions(query: ActionsQuery): Promise<ActionsResult> {
    const [page] = await aggregateActions<FacetPage<AutoActionAuditRecord>>(
      buildActionsPipeline(query),
      QUERY_OPTIONS,
    );
    const total = page?.total[0]?.n ?? 0;
    return {
      items: (page?.items ?? []).map(toActionSummary),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.ceil(total / query.pageSize),
      facets: {
        domain: page ? facetList(page, 'domain') : [],
        outcome: page ? facetList(page, 'outcome') : [],
      },
    };
  }

  async eventRows(query: EventsQuery, limit: number): Promise<ExplorerEventItem[]> {
    await ensureExplorerIndexes();
    const events = await getWatchdogEventsCollection();
    const textIds = await findTextMatchedIds(events, query.q);
    return aggregateEvents<ExplorerEventItem>(buildEventsRowsPipeline(query, limit, textIds));
  }

  async historyRows(query: HistoryQuery, limit: number): Promise<HeartbeatHistoryItem[]> {
    await ensureExplorerIndexes();
    const history = await getHistoryCollection();
    const rows = await history
      .aggregate<HistoryDocument>(buildHistoryRowsPipeline(query, limit), EXPORT_OPTIONS)
      .toArray();
    return rows.map(toHistoryItem);
  }

  async alertRows(query: AlertsQuery, limit: number): Promise<AlertSearchItem[]> {
    const rows = await aggregateAlerts<AlertRow>(
      buildAlertRowsPipeline(query, limit),
      EXPORT_OPTIONS,
    );
    return rows.map(toAlertItem);
  }

  async actionRows(query: ActionsQuery, limit: number): Promise<WatchdogActionSummary[]> {
    const rows = await aggregateActions<AutoActionAuditRecord>(
      buildActionRowsPipeline(query, limit),
      EXPORT_OPTIONS,
    );
    return rows.map(toActionSummary);
  }

  async report(
    query: EventsQuery,
    incidentLimit: number,
    attackLimit: number,
  ): Promise<ReportData> {
    await ensureExplorerIndexes();
    const [totals] = await aggregateEvents<FacetPage<never>>(buildReportTotalsPipeline(query));
    const incidents = await aggregateEvents<ExplorerEventItem>(
      buildEventsRowsPipeline({ ...query, verdict: ['incident'] }, incidentLimit),
    );
    const topAttacks = await aggregateEvents<ExplorerEventItem>(
      buildEventsRowsPipeline(
        { ...query, verdict: ['attack'], sort: 'severity', order: 'desc' },
        attackLimit,
      ),
    );
    const database = await getDatabase();
    const openAlerts = await database
      .collection(WATCHDOG_ALERTS_OWN_COLLECTION)
      .countDocuments({ acknowledged: false });
    return {
      totals: {
        events: totals?.total[0]?.n ?? 0,
        byVerdict: totals ? facetList(totals, 'verdict') : [],
        bySeverity: totals ? facetList(totals, 'severity') : [],
        byDomain: totals ? facetList(totals, 'domain') : [],
        byKind: totals ? facetList(totals, 'kind') : [],
        byOutcome: totals ? facetList(totals, 'outcome') : [],
      },
      topSources: totals ? facetList(totals, 'source') : [],
      incidents,
      topAttacks,
      openAlerts,
    };
  }
}
