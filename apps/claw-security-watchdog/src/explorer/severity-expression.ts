import { NO_CONTENT_OUTCOMES } from '../outcome/attack-outcome.constants';
import {
  CRITICAL_THREAT_KINDS,
  DISK_HIGH_PERCENT,
  DISK_KINDS,
  DISK_MEDIUM_PERCENT,
  FAIL2BAN_BAN_KIND,
  FAIL2BAN_KINDS,
  FAIL2BAN_MEDIUM_FAILURES,
  FAIL2BAN_RECIDIVE_FRAGMENT,
  HIGH_KINDS,
  HOST_KIND_PREFIX,
  HOST_LEVELS,
  LOW_SUSPICIOUS_KINDS,
  MEDIUM_GAP_KINDS,
  OUTCOME_GRADED_KINDS,
  SEVERITY_RANK,
  TAMPER_SOURCE,
  type SeverityClass,
} from './severity.constants';

/** A MongoDB aggregation expression. Built only from constants, never from user input. */
export type MongoExpression =
  Record<string, unknown> | string | number | boolean | null | unknown[];

const KIND: MongoExpression = { $ifNull: ['$rawEvidence.kind', ''] };
const CONFIRMED: MongoExpression = { $eq: ['$severity', 'confirmed-threat'] };
const SUSPICIOUS: MongoExpression = { $eq: ['$severity', 'suspicious'] };
const USED: MongoExpression = {
  $cond: [{ $isNumber: '$rawEvidence.usedPercent' }, '$rawEvidence.usedPercent', -1],
};

const kindIn = (kinds: readonly string[]): MongoExpression => ({ $in: [KIND, [...kinds]] });

/** Mirrors `classifyEventSeverity` (the parity is proven in the tests by evaluating this tree). */
export function buildSeverityClassExpression(): MongoExpression {
  const branch = (caseExpr: MongoExpression, then: SeverityClass): MongoExpression => ({
    case: caseExpr,
    then,
  });
  return {
    $switch: {
      branches: [
        branch({ $eq: ['$source', TAMPER_SOURCE] }, 'critical'),
        branch({ $and: [CONFIRMED, kindIn(CRITICAL_THREAT_KINDS)] }, 'critical'),
        branch({ $or: [CONFIRMED, kindIn(HIGH_KINDS)] }, 'high'),
        branch({ $and: [kindIn(DISK_KINDS), { $gte: [USED, DISK_HIGH_PERCENT] }] }, 'high'),
        branch({ $and: [kindIn(DISK_KINDS), { $gte: [USED, DISK_MEDIUM_PERCENT] }] }, 'medium'),
        branch(kindIn(DISK_KINDS), 'low'),
        branch(
          {
            $and: [
              { $eq: [KIND, FAIL2BAN_BAN_KIND] },
              {
                $or: [
                  {
                    $regexMatch: {
                      input: { $ifNull: ['$rawEvidence.jail', ''] },
                      regex: FAIL2BAN_RECIDIVE_FRAGMENT,
                      options: 'i',
                    },
                  },
                  {
                    $and: [
                      { $isNumber: '$rawEvidence.failures' },
                      { $gte: ['$rawEvidence.failures', FAIL2BAN_MEDIUM_FAILURES] },
                    ],
                  },
                ],
              },
            ],
          },
          'medium',
        ),
        branch(kindIn(FAIL2BAN_KINDS), 'low'),
        ...HOST_LEVELS.map((level) =>
          branch(
            {
              $and: [
                { $regexMatch: { input: KIND, regex: `^${HOST_KIND_PREFIX}` } },
                { $eq: [{ $ifNull: ['$rawEvidence.level', ''] }, level] },
              ],
            },
            level as SeverityClass,
          ),
        ),
        branch(kindIn(MEDIUM_GAP_KINDS), 'medium'),
        branch(
          {
            $and: [
              SUSPICIOUS,
              kindIn(OUTCOME_GRADED_KINDS),
              { $in: [{ $ifNull: ['$rawEvidence.outcome', ''] }, [...NO_CONTENT_OUTCOMES]] },
            ],
          },
          'low',
        ),
        branch({ $and: [SUSPICIOUS, { $not: [kindIn(LOW_SUSPICIOUS_KINDS)] }] }, 'medium'),
      ],
      default: 'low',
    },
  };
}

/** Numeric rank of a class expression, for sorting by severity. */
export function buildSeverityRankExpression(classField: string): MongoExpression {
  return {
    $switch: {
      branches: (Object.keys(SEVERITY_RANK) as SeverityClass[]).map((name) => ({
        case: { $eq: [classField, name] },
        // eslint-disable-next-line security/detect-object-injection -- name comes from the constant's own keys.
        then: SEVERITY_RANK[name],
      })),
      default: 1,
    },
  };
}
