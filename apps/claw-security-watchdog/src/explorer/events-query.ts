import { WATCHDOG_MONITORING_GAP_KINDS } from '../alerting/constants/alerting.constants';
import type { EventsQuery } from './explorer.types';
import { escapeRegex } from './regex-safety';
import { buildTermClause, parseSearchTerms, termReads, type SearchSchema } from './search-query';
import { buildSeverityClassExpression, buildSeverityRankExpression } from './severity-expression';
import { buildVerdictExpression } from './verdict-expression';

export { escapeRegex } from './regex-safety';

export const FACET_LIMIT = 20;
/** The text-index phase returns at most this many ids; the rest is reached by the substring fallback. */
export const TEXT_MATCH_LIMIT = 1_000;

export type MongoStage = Record<string, unknown>;

/** The case-insensitive literal substring (covers prefix) matcher for one field. */
export function literalMatch(text: string): { $regex: string; $options: string } {
  return { $regex: escapeRegex(text), $options: 'i' };
}

/** `$text` phrase for the text-index phase: user words become one quoted phrase, never operators. */
export function buildTextSearchPhrase(text: string): string {
  return `"${text.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim()}"`;
}

export const EVENTS_SEARCH_SCHEMA: SearchSchema = {
  text: ['summary', 'source', 'rawEvidence.kind'],
  fields: {
    source: { paths: ['source'], exact: false },
    ip: { paths: ['source'], exact: false },
    kind: { paths: ['rawEvidence.kind', 'rawEvidence.detectorKind'], exact: false },
    domain: { paths: ['domain'], exact: true },
    severity: { paths: ['_sev', 'severity'], exact: true },
    verdict: { paths: ['_verdict'], exact: true },
    outcome: { paths: ['rawEvidence.outcome'], exact: true },
  },
};
/** Paths that exist only after `$addFields`: a term reading one is matched after the classification. */
const COMPUTED_PATHS: readonly string[] = ['_sev', '_verdict'];

/** The one free-text term the text index may help with, or null. */
export function textPhaseTerm(text: string | null): string | null {
  const [only, ...rest] = parseSearchTerms(text);
  return only !== undefined && rest.length === 0 && only.field === null && !only.negated
    ? only.value
    : null;
}

function searchClauses(
  query: EventsQuery,
  computed: boolean,
  textIds: readonly string[],
): Record<string, unknown>[] {
  const helped = textPhaseTerm(query.q) !== null && textIds.length > 0;
  const extra = helped ? [{ id: { $in: [...textIds] } }] : [];
  return parseSearchTerms(query.q)
    .filter((term) => termReads(term, EVENTS_SEARCH_SCHEMA, COMPUTED_PATHS) === computed)
    .map((term) => buildTermClause(term, EVENTS_SEARCH_SCHEMA, extra));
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
  clauses.push(...searchClauses(query, false, textIds));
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

/** Filter, then classify (severity class, kind, verdict), then the search terms that need those. */
function buildEventsStages(query: EventsQuery, textIds: readonly string[]): MongoStage[] {
  const computed = searchClauses(query, true, textIds);
  return [
    { $match: buildEventsMatch(query, textIds) },
    {
      $addFields: {
        _sev: buildSeverityClassExpression(),
        _kind: { $ifNull: ['$rawEvidence.kind', null] },
        _verdict: buildVerdictExpression(),
        _outcome: { $ifNull: ['$rawEvidence.outcome', null] },
      },
    },
    ...(computed.length === 0 ? [] : [{ $match: { $and: computed } }]),
    { $addFields: { _rank: buildSeverityRankExpression('$_sev') } },
  ];
}

function sortStage(query: EventsQuery): MongoStage {
  const direction = query.order === 'asc' ? 1 : -1;
  return query.sort === 'severity'
    ? { $sort: { _rank: direction, detectedAt: -1, _id: -1 } }
    : { $sort: { detectedAt: direction, _id: direction } };
}

const ITEM_PROJECTION: MongoStage = {
  $project: {
    _id: 0,
    id: 1,
    detectedAt: 1,
    domain: 1,
    source: 1,
    kind: '$_kind',
    severity: '$_sev',
    rawSeverity: '$severity',
    verdict: '$_verdict',
    outcome: '$_outcome',
    summary: 1,
    evidence: { $ifNull: ['$rawEvidence', {}] },
  },
};

function classMatch(field: string, values: readonly string[]): MongoStage[] {
  return values.length === 0
    ? []
    : [{ $match: Object.fromEntries([[field, { $in: [...values] }]]) }];
}

/** Most events are not about a request, so the facet counts only the ones that have an outcome. */
const OUTCOME_FACET: MongoStage[] = [
  { $match: { _outcome: { $ne: null } } },
  ...topFacet('$_outcome'),
];

/** One aggregation: filter, classify, then page + total + six facets in one `$facet` (bounded). */
export function buildEventsPipeline(
  query: EventsQuery,
  textIds: readonly string[] = [],
): MongoStage[] {
  const severity = classMatch('_sev', query.severity);
  const verdict = classMatch('_verdict', query.verdict);
  const outcome = classMatch('_outcome', query.outcome);
  const all = [...severity, ...verdict, ...outcome];
  return [
    ...buildEventsStages(query, textIds),
    {
      $facet: {
        items: [
          ...all,
          sortStage(query),
          { $skip: (query.page - 1) * query.pageSize },
          { $limit: query.pageSize },
          ITEM_PROJECTION,
        ],
        total: [...all, { $count: 'n' }],
        severity: [...verdict, ...outcome, ...topFacet('$_sev')],
        domain: [...all, ...topFacet('$domain')],
        source: [...all, ...topFacet('$source')],
        kind: [...all, ...topFacet('$_kind')],
        verdict: [...severity, ...outcome, ...topFacet('$_verdict')],
        outcome: [...severity, ...verdict, ...OUTCOME_FACET],
      },
    },
  ];
}

/** The same filters without `$facet` (its one output document is capped at 16 MB): for exports. */
export function buildEventsRowsPipeline(
  query: EventsQuery,
  limit: number,
  textIds: readonly string[] = [],
): MongoStage[] {
  return [
    ...buildEventsStages(query, textIds),
    ...classMatch('_sev', query.severity),
    ...classMatch('_verdict', query.verdict),
    ...classMatch('_outcome', query.outcome),
    sortStage(query),
    { $limit: limit },
    ITEM_PROJECTION,
  ];
}

/** Report counts by verdict, severity class, domain, kind and source for one filtered range. */
export function buildReportTotalsPipeline(query: EventsQuery): MongoStage[] {
  return [
    ...buildEventsStages(query, []),
    {
      $facet: {
        total: [{ $count: 'n' }],
        verdict: topFacet('$_verdict'),
        severity: topFacet('$_sev'),
        domain: topFacet('$domain'),
        kind: topFacet('$_kind'),
        source: topFacet('$source'),
        outcome: OUTCOME_FACET,
      },
    },
  ];
}
