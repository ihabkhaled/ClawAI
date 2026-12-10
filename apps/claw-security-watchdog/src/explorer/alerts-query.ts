import { WATCHDOG_EVENTS_COLLECTION } from '../shared/mongo-client';
import { FACET_LIMIT, type MongoStage } from './events-query';
import type { AlertsQuery } from './explorer.types';
import { buildSearchClauses, type SearchSchema } from './search-query';
import { buildVerdictExpression } from './verdict-expression';

export const ALERTS_SEARCH_SCHEMA: SearchSchema = {
  text: ['explanation', 'source', '_kind'],
  fields: {
    source: { paths: ['source'], exact: false },
    ip: { paths: ['source'], exact: false },
    kind: { paths: ['_kind'], exact: false },
    domain: { paths: ['domain'], exact: true },
    severity: { paths: ['severity'], exact: true },
    verdict: { paths: ['_verdict'], exact: true },
    status: { paths: ['status'], exact: true },
    outcome: { paths: ['outcome'], exact: true },
  },
};

type FilterName = 'severity' | 'domain' | 'status' | 'verdict' | 'outcome';

function baseMatch(query: AlertsQuery): MongoStage[] {
  const clauses: Record<string, unknown>[] = [];
  if (query.acknowledged !== 'all') {
    clauses.push({ acknowledged: query.acknowledged === 'true' });
  }
  if (query.noise !== 'all') {
    // `$ne` keeps break-outs and old rows, which have no campaign, in the main list.
    clauses.push({ 'campaign.noise': query.noise === 'only' ? true : { $ne: true } });
  }
  if (query.from !== null || query.to !== null) {
    clauses.push({
      createdAt: {
        ...(query.from === null ? {} : { $gte: query.from }),
        ...(query.to === null ? {} : { $lte: query.to }),
      },
    });
  }
  return clauses.length === 0 ? [] : [{ $match: { $and: clauses } }];
}

/**
 * The last folded event. One lookup per document, so it runs only for the documents that are
 * returned, never for every alert a search matches.
 */
function lastEventStages(): MongoStage[] {
  return [
    {
      $lookup: {
        from: WATCHDOG_EVENTS_COLLECTION,
        localField: 'lastEventId',
        foreignField: 'id',
        as: '_events',
      },
    },
    { $addFields: { _event: { $arrayElemAt: ['$_events', 0] } } },
  ];
}

/**
 * Kind, severity and verdict from what the alert itself stores (`alert-kind-backfill.ts` gives old
 * rows their kind). After `lastEventStages` the event's own values are used where the alert has none.
 */
function classifyStages(): MongoStage[] {
  return [
    {
      $addFields: {
        _kind: {
          $ifNull: [
            '$kind',
            {
              $ifNull: [
                '$_event.rawEvidence.kind',
                { $ifNull: ['$_event.rawEvidence.detectorKind', null] },
              ],
            },
          ],
        },
        // Rows stored before the alert kept its probe family read it from the last event.
        _probeFamily: '$_event.rawEvidence.evidence.probeFamily',
        _eventSeverity: {
          $ifNull: [
            '$_event.severity',
            {
              $cond: [
                {
                  $and: [{ $eq: ['$isLikelyRealThreat', true] }, { $eq: ['$severity', 'high'] }],
                },
                'confirmed-threat',
                'suspicious',
              ],
            },
          ],
        },
      },
    },
    {
      $addFields: {
        _verdict: buildVerdictExpression({
          kind: { $ifNull: ['$_kind', ''] },
          severity: '$_eventSeverity',
          summary: '$explanation',
          source: '$source',
          domain: '$domain',
        }),
        _rank: { $cond: [{ $eq: ['$severity', 'high'] }, 2, 1] },
        _lastSeen: { $ifNull: ['$lastSeenAt', '$createdAt'] },
      },
    },
    { $project: { _events: 0, _event: 0, _eventSeverity: 0 } },
  ];
}

function stages(query: AlertsQuery): MongoStage[] {
  const search = buildSearchClauses(query.q, ALERTS_SEARCH_SCHEMA);
  return [
    ...baseMatch(query),
    ...classifyStages(),
    ...(search.length === 0 ? [] : [{ $match: { $and: search } }]),
  ];
}

/** The returned page, completed from each alert's last event. */
function detailStages(): MongoStage[] {
  return [...lastEventStages(), ...classifyStages()];
}

/** The csv filters, optionally without one of them (a facet ignores its own filter). */
function filters(query: AlertsQuery, except: FilterName | null = null): MongoStage[] {
  const entries: [FilterName, string, readonly string[]][] = [
    ['severity', 'severity', query.severity],
    ['domain', 'domain', query.domain],
    ['status', 'status', query.status],
    ['verdict', '_verdict', query.verdict],
    ['outcome', 'outcome', query.outcome],
  ];
  return entries
    .filter(([name, , values]) => name !== except && values.length > 0)
    .map(([, field, values]) => ({ $match: Object.fromEntries([[field, { $in: [...values] }]]) }));
}

function sortStage(query: AlertsQuery): MongoStage {
  const direction = query.order === 'asc' ? 1 : -1;
  if (query.sort === 'severity') return { $sort: { _rank: direction, createdAt: -1, _id: -1 } };
  if (query.sort === 'lastSeenAt') return { $sort: { _lastSeen: direction, _id: direction } };
  return { $sort: { createdAt: direction, _id: direction } };
}

function facet(query: AlertsQuery, name: FilterName, field: string): MongoStage[] {
  return [
    ...filters(query, name),
    { $group: { _id: field, count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    { $limit: FACET_LIMIT },
    { $project: { _id: 0, value: '$_id', count: 1 } },
  ];
}

export function buildAlertsPipeline(query: AlertsQuery): MongoStage[] {
  return [
    ...stages(query),
    {
      $facet: {
        items: [
          ...filters(query),
          sortStage(query),
          { $skip: (query.page - 1) * query.pageSize },
          { $limit: query.pageSize },
          ...detailStages(),
        ],
        total: [...filters(query), { $count: 'n' }],
        severity: facet(query, 'severity', '$severity'),
        domain: facet(query, 'domain', '$domain'),
        status: facet(query, 'status', '$status'),
        verdict: facet(query, 'verdict', '$_verdict'),
        // Alerts that are not about a request have no outcome and are not counted here.
        outcome: [
          { $match: { outcome: { $type: 'string' } } },
          ...facet(query, 'outcome', '$outcome'),
        ],
      },
    },
  ];
}

/** One alert, classified the same way the search classifies it. */
export function buildAlertByIdPipeline(id: string): MongoStage[] {
  return [{ $match: { _id: id } }, ...detailStages(), { $limit: 1 }];
}

export function buildAlertRowsPipeline(query: AlertsQuery, limit: number): MongoStage[] {
  return [
    ...stages(query),
    ...filters(query),
    sortStage(query),
    { $limit: limit },
    ...detailStages(),
  ];
}
