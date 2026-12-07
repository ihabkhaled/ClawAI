import { FACET_LIMIT, type MongoStage } from './events-query';
import type { ActionsQuery } from './explorer.types';
import { buildSearchClauses, type SearchSchema } from './search-query';

export const ACTIONS_SEARCH_SCHEMA: SearchSchema = {
  text: ['justification', 'actionType', 'target'],
  fields: {
    source: { paths: ['target', '_source'], exact: false },
    ip: { paths: ['target', '_source'], exact: false },
    kind: { paths: ['actionType'], exact: false },
    domain: { paths: ['domain'], exact: true },
    status: { paths: ['_outcome', 'status'], exact: true },
  },
};

type FilterName = 'domain' | 'outcome';

/** Mirrors `toActionOutcome` and `toActionSource` of the dashboard reader. */
const COMPUTED: MongoStage = {
  $addFields: {
    _outcome: {
      $cond: [
        { $or: [{ $eq: ['$dryRun', true] }, { $eq: ['$status', 'dry-run'] }] },
        'SIMULATED',
        {
          $cond: [{ $in: ['$status', ['executed', 'undo-executed']] }, 'SUCCEEDED', 'FAILED'],
        },
      ],
    },
    _source: {
      $cond: [{ $in: ['$actionSource', ['fail2ban', 'host']] }, '$actionSource', 'auto-action'],
    },
  },
};

function stages(query: ActionsQuery): MongoStage[] {
  const range =
    query.from === null && query.to === null
      ? []
      : [
          {
            $match: {
              decidedAt: {
                ...(query.from === null ? {} : { $gte: query.from }),
                ...(query.to === null ? {} : { $lte: query.to }),
              },
            },
          },
        ];
  const search = buildSearchClauses(query.q, ACTIONS_SEARCH_SCHEMA);
  return [...range, COMPUTED, ...(search.length === 0 ? [] : [{ $match: { $and: search } }])];
}

function filters(query: ActionsQuery, except: FilterName | null = null): MongoStage[] {
  const entries: [FilterName, string, readonly string[]][] = [
    ['domain', 'domain', query.domain],
    ['outcome', '_outcome', query.outcome],
  ];
  return entries
    .filter(([name, , values]) => name !== except && values.length > 0)
    .map(([, field, values]) => ({ $match: Object.fromEntries([[field, { $in: [...values] }]]) }));
}

function sortStage(query: ActionsQuery): MongoStage {
  const direction = query.order === 'asc' ? 1 : -1;
  return { $sort: { decidedAt: direction, _id: direction } };
}

function facet(query: ActionsQuery, name: FilterName, field: string): MongoStage[] {
  return [
    ...filters(query, name),
    { $group: { _id: field, count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    { $limit: FACET_LIMIT },
    { $project: { _id: 0, value: '$_id', count: 1 } },
  ];
}

export function buildActionsPipeline(query: ActionsQuery): MongoStage[] {
  return [
    ...stages(query),
    {
      $facet: {
        items: [
          ...filters(query),
          sortStage(query),
          { $skip: (query.page - 1) * query.pageSize },
          { $limit: query.pageSize },
        ],
        total: [...filters(query), { $count: 'n' }],
        domain: facet(query, 'domain', '$domain'),
        outcome: facet(query, 'outcome', '$_outcome'),
      },
    },
  ];
}

export function buildActionRowsPipeline(query: ActionsQuery, limit: number): MongoStage[] {
  return [...stages(query), ...filters(query), sortStage(query), { $limit: limit }];
}
