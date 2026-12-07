import { SEVERITY_RANK } from './severity.constants';
import type { HistoryQuery } from './explorer.types';
import { FACET_LIMIT, type MongoStage } from './events-query';
import { buildSearchClauses, type SearchSchema } from './search-query';

export const HISTORY_SEARCH_SCHEMA: SearchSchema = {
  text: ['domain', 'reason', 'message'],
  fields: {
    kind: { paths: ['reason'], exact: false },
    domain: { paths: ['domain'], exact: true },
    severity: { paths: ['severity'], exact: true },
    status: { paths: ['state'], exact: true },
  },
};

export function buildHistoryMatch(query: HistoryQuery): Record<string, unknown> {
  const clauses: Record<string, unknown>[] = [];
  if (query.from !== null || query.to !== null) {
    clauses.push({
      at: {
        ...(query.from === null ? {} : { $gte: query.from }),
        ...(query.to === null ? {} : { $lte: query.to }),
      },
    });
  }
  if (query.domain.length > 0) clauses.push({ domain: { $in: query.domain } });
  if (query.state !== null) clauses.push({ state: query.state });
  if (query.severity.length > 0) clauses.push({ severity: { $in: query.severity } });
  clauses.push(...buildSearchClauses(query.q, HISTORY_SEARCH_SCHEMA));
  return clauses.length === 0 ? {} : { $and: clauses };
}

function facet(field: string): MongoStage[] {
  return [
    { $group: { _id: field, count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    { $limit: FACET_LIMIT },
    { $project: { _id: 0, value: '$_id', count: 1 } },
  ];
}

function historyOrder(query: HistoryQuery): MongoStage[] {
  const direction = query.order === 'asc' ? 1 : -1;
  const rank = {
    $switch: {
      branches: Object.entries(SEVERITY_RANK).map(([name, value]) => ({
        case: { $eq: ['$severity', name] },
        then: value,
      })),
      default: 1,
    },
  };
  const sortByField: Record<HistoryQuery['sort'], Record<string, 1 | -1>> = {
    severity: { _rank: direction, at: -1, _id: -1 },
    domain: { domain: direction, at: -1, _id: -1 },
    at: { at: direction, _id: direction },
  };
  const sort = sortByField[query.sort];
  return [...(query.sort === 'severity' ? [{ $addFields: { _rank: rank } }] : []), { $sort: sort }];
}

const HISTORY_PROJECTION: MongoStage = {
  $project: {
    _id: 1,
    at: 1,
    domain: 1,
    state: 1,
    reason: { $ifNull: ['$reason', null] },
    message: 1,
    severity: 1,
  },
};

/** Filtered rows without `$facet`, for exports. */
export function buildHistoryRowsPipeline(query: HistoryQuery, limit: number): MongoStage[] {
  return [
    { $match: buildHistoryMatch(query) },
    ...historyOrder(query),
    { $limit: limit },
    HISTORY_PROJECTION,
  ];
}

export function buildHistoryPipeline(query: HistoryQuery): MongoStage[] {
  return [
    { $match: buildHistoryMatch(query) },
    {
      $facet: {
        items: [
          ...historyOrder(query),
          { $skip: (query.page - 1) * query.pageSize },
          { $limit: query.pageSize },
          HISTORY_PROJECTION,
        ],
        total: [{ $count: 'n' }],
        domain: facet('$domain'),
        state: facet('$state'),
        severity: facet('$severity'),
      },
    },
  ];
}
