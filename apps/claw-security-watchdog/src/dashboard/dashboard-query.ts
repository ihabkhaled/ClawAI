import { WATCHDOG_MONITORING_GAP_KINDS } from '../alerting/constants/alerting.constants';
import type { MongoStage } from '../explorer/events-query';
import type { InsightsWindow } from '../explorer/explorer.types';
import { INSIGHTS_WINDOWS, insightsWindowStart } from '../explorer/insights';
import { TAMPER_SOURCE } from '../explorer/severity.constants';
import { ONE_PER_REQUEST_STAGE } from '../outcome/one-per-request';
import type { TriageDocument } from '../triage/triage.types';
import {
  ACK_SAMPLE_LIMIT,
  ATTENTION_OUTCOMES,
  FAMILY_ROW_LIMIT,
  NEEDS_ATTENTION_LIMIT,
  SELF_PROBE_KIND,
  TOP_ATTACKER_LIMIT,
} from './dashboard.constants';

/**
 * An attack request is an event that carries an outcome. The watchdog's own self-probe is not an
 * attacker. `detectedAt` is ISO text on events, so the range compares strings.
 */
export function buildAttackMatch(window: InsightsWindow, now: Date): Record<string, unknown> {
  return {
    detectedAt: { $gte: insightsWindowStart(window, now).toISOString() },
    'rawEvidence.outcome': { $exists: true, $ne: null },
    'rawEvidence.kind': { $ne: SELF_PROBE_KIND },
  };
}

/**
 * The funnel and the attacker table count web requests. SSH, database and MCP findings also carry an
 * outcome, but only a web request has a method.
 */
function buildHttpAttackMatch(window: InsightsWindow, now: Date): Record<string, unknown> {
  return { ...buildAttackMatch(window, now), 'rawEvidence.evidence.method': { $type: 'string' } };
}

export function buildOutcomeTotalsPipeline(window: InsightsWindow, now: Date): MongoStage[] {
  return [
    { $match: buildHttpAttackMatch(window, now) },
    ONE_PER_REQUEST_STAGE,
    { $group: { _id: '$outcome', count: { $sum: 1 } } },
    { $project: { _id: 0, outcome: '$_id', count: 1 } },
  ];
}

export function buildTopAttackersPipeline(window: InsightsWindow, now: Date): MongoStage[] {
  return [
    { $match: { ...buildHttpAttackMatch(window, now), source: { $type: 'string', $ne: '' } } },
    ONE_PER_REQUEST_STAGE,
    {
      $group: {
        _id: { source: '$source', outcome: '$outcome' },
        count: { $sum: 1 },
        lastSeenAt: { $max: '$detectedAt' },
      },
    },
    {
      $group: {
        _id: '$_id.source',
        requests: { $sum: '$count' },
        lastSeenAt: { $max: '$lastSeenAt' },
        outcomes: { $push: { outcome: '$_id.outcome', count: '$count' } },
      },
    },
    { $sort: { requests: -1, _id: 1 } },
    { $limit: TOP_ATTACKER_LIMIT },
    { $project: { _id: 0, source: '$_id', requests: 1, lastSeenAt: 1, outcomes: 1 } },
  ];
}

/** The latest fail2ban record per source, over everything retained: a ban can outlive the window. */
export function buildBanStatePipeline(sources: readonly string[]): MongoStage[] {
  return [
    {
      $match: {
        source: { $in: [...sources] },
        'rawEvidence.kind': { $in: ['fail2ban-ban', 'fail2ban-unban'] },
      },
    },
    { $sort: { detectedAt: -1 } },
    { $group: { _id: '$source', kind: { $first: '$rawEvidence.kind' } } },
    { $match: { kind: 'fail2ban-ban' } },
    { $project: { _id: 0, source: '$_id' } },
  ];
}

/** Probe family name, else the first signature category, else the detector kind. */
const FAMILY_EXPRESSION = {
  $ifNull: [
    '$family',
    {
      $ifNull: [
        {
          $arrayElemAt: [
            {
              $cond: [{ $isArray: ['$categories'] }, '$categories', []],
            },
            0,
          ],
        },
        { $ifNull: ['$kind', 'unknown'] },
      ],
    },
  ],
};

export function buildFamiliesPipeline(window: InsightsWindow, now: Date): MongoStage[] {
  const start = insightsWindowStart(window, now);
  // eslint-disable-next-line security/detect-object-injection -- `window` is a validated enum
  const { bucketMs } = INSIGHTS_WINDOWS[window];
  const at = { $dateFromString: { dateString: '$detectedAt', onError: start, onNull: start } };
  return [
    { $match: buildAttackMatch(window, now) },
    ONE_PER_REQUEST_STAGE,
    {
      $group: {
        _id: {
          index: { $floor: { $divide: [{ $subtract: [at, start] }, bucketMs] } },
          family: FAMILY_EXPRESSION,
        },
        count: { $sum: 1 },
      },
    },
    { $sort: { count: -1, _id: 1 } },
    { $limit: FAMILY_ROW_LIMIT },
    { $project: { _id: 0, index: '$_id.index', family: '$_id.family', count: 1 } },
  ];
}

export function buildHourOfDayPipeline(window: InsightsWindow, now: Date): MongoStage[] {
  const at = { $dateFromString: { dateString: '$detectedAt', onError: null, onNull: null } };
  return [
    { $match: buildAttackMatch(window, now) },
    ONE_PER_REQUEST_STAGE,
    { $group: { _id: { $hour: at }, count: { $sum: 1 } } },
    { $project: { _id: 0, hour: '$_id', count: 1 } },
  ];
}

/** Alerts an admin resolved, or snoozed until a time that has not passed yet. */
export function buildHiddenAlertsFilter(now: Date): Record<string, unknown> {
  return { $or: [{ resolution: { $exists: true } }, { 'snooze.until': { $gt: now } }] };
}

/**
 * What each triaged alert is hidden by, matched against its `_seen` time. A resolution covers what
 * was seen up to then. A snooze also covers later activity, unless that was answered with something
 * that is never read as safe (`outcome` is the latest answer, and one alert holds one outcome class).
 */
export function buildHiddenAlertClauses(
  triaged: readonly TriageDocument[],
  now: Date,
): Record<string, unknown>[] {
  return triaged.flatMap(({ _id, resolution, snooze }) => [
    ...(resolution ? [{ _id, _seen: { $lte: resolution.at } }] : []),
    ...(snooze && snooze.until > now
      ? [
          {
            _id,
            $or: [{ _seen: { $lte: snooze.at } }, { outcome: { $nin: [...ATTENTION_OUTCOMES] } }],
          },
        ]
      : []),
  ]);
}

/**
 * Open alerts a person has to look at, whatever their age: an unread served request does not stop
 * mattering when it leaves the window. `hidden` comes from `buildHiddenAlertClauses`.
 */
export function buildNeedsAttentionPipeline(
  hidden: readonly Record<string, unknown>[] = [],
): MongoStage[] {
  const outcomes = [...ATTENTION_OUTCOMES];
  const gapKinds = [...WATCHDOG_MONITORING_GAP_KINDS];
  return [
    {
      $match: {
        acknowledged: { $ne: true },
        $or: [
          { outcome: { $in: outcomes } },
          ...outcomes.map((outcome) => ({ [`outcomeCounts.${outcome}`]: { $gt: 0 } })),
          { source: TAMPER_SOURCE },
          { category: 'monitoring-gap' },
          { kind: { $in: gapKinds } },
        ],
      },
    },
    { $addFields: { _seen: { $ifNull: ['$lastSeenAt', '$createdAt'] } } },
    ...(hidden.length === 0 ? [] : [{ $match: { $nor: [...hidden] } }]),
    { $sort: { _seen: -1, _id: 1 } },
    { $limit: NEEDS_ATTENTION_LIMIT },
    {
      $project: {
        kind: 1,
        source: 1,
        outcome: 1,
        outcomeCounts: 1,
        explanation: 1,
        lastSeenAt: '$_seen',
      },
    },
  ];
}

/** Alerts a person (not the auto-resolve sweep) acknowledged inside the window. */
export function buildAcknowledgementsPipeline(window: InsightsWindow, now: Date): MongoStage[] {
  return [
    {
      $match: {
        acknowledged: true,
        acknowledgedAt: { $gte: insightsWindowStart(window, now) },
        acknowledgedByUserId: { $nin: ['system', null] },
      },
    },
    { $sort: { acknowledgedAt: -1 } },
    { $limit: ACK_SAMPLE_LIMIT },
    { $project: { _id: 0, createdAt: 1, acknowledgedAt: 1 } },
  ];
}

/** The self-test's request was seen in the log AND the edge refused it (it answers 404). */
export const SELF_TEST_OK_FILTER: Record<string, unknown> = {
  'rawEvidence.kind': SELF_PROBE_KIND,
  'rawEvidence.evidence.status': 404,
};

/** What `src/self-test` emits when either half of a run fails. */
export const SELF_TEST_FAILURE_FILTER: Record<string, unknown> = {
  'rawEvidence.kind': 'monitoring-gap',
  'rawEvidence.check': 'self-test',
};
