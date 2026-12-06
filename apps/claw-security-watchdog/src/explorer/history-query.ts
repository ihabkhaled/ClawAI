import { SEVERITY_RANK } from './severity.constants';
import type { HistoryQuery } from './explorer.types';
import { FACET_LIMIT, literalMatch, type MongoStage } from './events-query';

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
  if (query.q !== null) {
    const match = literalMatch(query.q);
    clauses.push({ $or: [{ domain: match }, { reason: match }, { message: match }] });
  }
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

export function buildHistoryPipeline(query: HistoryQuery): MongoStage[] {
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
  return [
    { $match: buildHistoryMatch(query) },
    ...(query.sort === 'severity' ? [{ $addFields: { _rank: rank } }] : []),
    {
      $facet: {
        items: [
          { $sort: sort },
          { $skip: (query.page - 1) * query.pageSize },
          { $limit: query.pageSize },
          {
            $project: {
              _id: 1,
              at: 1,
              domain: 1,
              state: 1,
              reason: { $ifNull: ['$reason', null] },
              message: 1,
              severity: 1,
            },
          },
        ],
        total: [{ $count: 'n' }],
        domain: facet('$domain'),
        state: facet('$state'),
        severity: facet('$severity'),
      },
    },
  ];
}
