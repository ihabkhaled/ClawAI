import { TAMPER_SOURCE } from './severity.constants';
import type { MongoExpression } from './severity-expression';
import { SUMMARY_VERDICTS, VERDICT_KINDS, VULNERABILITY_DOMAIN } from './verdict.constants';

/** Where each input of the verdict lives in the documents of one pipeline. */
export interface VerdictFields {
  kind: MongoExpression;
  severity: MongoExpression;
  summary: string;
  source: string;
  domain: string;
}

/** The effective kind of an event document: `rawEvidence.kind`, else the MCP watcher's `detectorKind`. */
const EVENT_KIND_EXPRESSION: MongoExpression = {
  $ifNull: ['$rawEvidence.kind', { $ifNull: ['$rawEvidence.detectorKind', ''] }],
};

const EVENT_FIELDS: VerdictFields = {
  kind: EVENT_KIND_EXPRESSION,
  severity: '$severity',
  summary: '$summary',
  source: '$source',
  domain: '$domain',
};

const asString = (value: MongoExpression): MongoExpression => ({
  $cond: [{ $eq: [{ $type: value }, 'string'] }, value, ''],
});

/** Mirrors `classifyVerdict` (the parity is proven in the tests by evaluating this tree). */
export function buildVerdictExpression(fields: VerdictFields = EVENT_FIELDS): MongoExpression {
  const kind = asString(fields.kind);
  const parts: MongoExpression = { $split: [kind, '+'] };
  const summary = asString(fields.summary);
  return {
    $switch: {
      branches: [
        ...VERDICT_KINDS.map((entry) => ({
          case: { $gt: [{ $size: { $setIntersection: [parts, [...entry.kinds]] } }, 0] },
          then: entry.verdict,
        })),
        ...SUMMARY_VERDICTS.map((entry) => ({
          case: {
            $and: [
              { $eq: [kind, ''] },
              { $or: entry.patterns.map((regex) => ({ $regexMatch: { input: summary, regex } })) },
            ],
          },
          then: entry.verdict,
        })),
        { case: { $eq: [fields.source, TAMPER_SOURCE] }, then: 'incident' },
        { case: { $eq: [fields.domain, VULNERABILITY_DOMAIN] }, then: 'posture' },
        { case: { $eq: [fields.severity, 'confirmed-threat'] }, then: 'incident' },
        { case: { $eq: [fields.severity, 'info'] }, then: 'activity' },
      ],
      default: 'attack',
    },
  };
}
