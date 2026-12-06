import { WATCHDOG_MONITORING_GAP_KINDS } from '../alerting/constants/alerting.constants';
import type { EventsQuery } from './explorer.types';
import { buildSeverityClassExpression, buildSeverityRankExpression } from './severity-expression';

export const FACET_LIMIT = 20;
/** The text-index phase returns at most this many ids; the rest is reached by the substring fallback. */
export const TEXT_MATCH_LIMIT = 1_000;

export type MongoStage = Record<string, unknown>;

/** Escapes every regex metacharacter, so user text is only ever a literal. */
export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The case-insensitive literal substring (covers prefix) matcher for one field. */
export function literalMatch(text: string): { $regex: string; $options: string } {
  return { $regex: escapeRegex(text), $options: 'i' };
}

/** `$text` phrase for the text-index phase: user words become one quoted phrase, never operators. */
export function buildTextSearchPhrase(text: string): string {
  return `"${text.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim()}"`;
}

/** Indexed pre-filters only (no severity class: it is computed after). `textIds` = ids the text index matched. */
export function buildEventsMatch(
  query: EventsQuery,
  textIds: readonly string[] = [],
): Record<string, unknown> {
  const clauses: Record<string, unknown>[] = [];
  if (query.from !== null || query.to !== null) {
    clauses.push({
      detectedAt: {
        ...(query.from === null ? {} : { $gte: query.from }),
        ...(query.to === null ? {} : { $lte: query.to }),
      },
    });
  }
  if (query.domain.length > 0) clauses.push({ domain: { $in: query.domain } });
  if (query.source !== null) clauses.push({ source: query.source });
  if (query.kind !== null) clauses.push({ 'rawEvidence.kind': query.kind });
  if (query.category === 'monitoring-gap') {
    clauses.push({ 'rawEvidence.kind': { $in: [...WATCHDOG_MONITORING_GAP_KINDS] } });
  } else if (query.category === 'threat') {
    clauses.push({ 'rawEvidence.kind': { $nin: [...WATCHDOG_MONITORING_GAP_KINDS] } });
  }
  if (query.q !== null) {
    const match = literalMatch(query.q);
    const alternatives: Record<string, unknown>[] = [
      { summary: match },
      { source: match },
      { 'rawEvidence.kind': match },
    ];
    if (textIds.length > 0) alternatives.push({ id: { $in: [...textIds] } });
    clauses.push({ $or: alternatives });
  }
  return clauses.length === 0 ? {} : { $and: clauses };
}

function topFacet(field: string): MongoStage[] {
  return [
    { $group: { _id: field, count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    { $limit: FACET_LIMIT },
    { $project: { _id: 0, value: { $ifNull: ['$_id', ''] }, count: 1 } },
  ];
}

/** One aggregation: filter, classify, then page + total + four facets in one `$facet` (bounded). */
export function buildEventsPipeline(
  query: EventsQuery,
  textIds: readonly string[] = [],
): MongoStage[] {
  const severityMatch: MongoStage[] =
    query.severity.length === 0 ? [] : [{ $match: { _sev: { $in: query.severity } } }];
  const direction = query.order === 'asc' ? 1 : -1;
  const sortStage: MongoStage =
    query.sort === 'severity'
      ? { $sort: { _rank: direction, detectedAt: -1, _id: -1 } }
      : { $sort: { detectedAt: direction, _id: direction } };
  return [
    { $match: buildEventsMatch(query, textIds) },
    {
      $addFields: {
        _sev: buildSeverityClassExpression(),
        _kind: { $ifNull: ['$rawEvidence.kind', null] },
      },
    },
    { $addFields: { _rank: buildSeverityRankExpression('$_sev') } },
    {
      $facet: {
        items: [
          ...severityMatch,
          sortStage,
          { $skip: (query.page - 1) * query.pageSize },
          { $limit: query.pageSize },
          {
            $project: {
              _id: 0,
              id: 1,
              detectedAt: 1,
              domain: 1,
              source: 1,
              kind: '$_kind',
              severity: '$_sev',
              rawSeverity: '$severity',
              summary: 1,
              evidence: { $ifNull: ['$rawEvidence', {}] },
            },
          },
        ],
        total: [...severityMatch, { $count: 'n' }],
        severity: topFacet('$_sev'),
        domain: [...severityMatch, ...topFacet('$domain')],
        source: [...severityMatch, ...topFacet('$source')],
        kind: [...severityMatch, ...topFacet('$_kind')],
      },
    },
  ];
}
