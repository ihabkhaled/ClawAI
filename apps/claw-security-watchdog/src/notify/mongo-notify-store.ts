import type { Collection, Document } from 'mongodb';

import {
  WATCHDOG_ALERT_STATUS_EMAIL_FAILED,
  WATCHDOG_ALERT_STATUS_EMAILED,
  WATCHDOG_ALERT_STATUS_PENDING,
  WATCHDOG_ALERTS_OWN_COLLECTION,
  WATCHDOG_MONITORING_GAP_KINDS,
} from '../alerting/constants/alerting.constants';
import { ATTENTION_OUTCOMES } from '../dashboard/dashboard.constants';
import { NO_CONTENT_OUTCOMES } from '../outcome/attack-outcome.constants';
import { ONE_PER_REQUEST_STAGE } from '../outcome/one-per-request';
import { logger } from '../shared/logger';
import { getDatabase, getWatchdogEventsCollection } from '../shared/mongo-client';
import { TRIAGE_COLLECTION } from '../triage/triage.constants';
import type { TriageDocument } from '../triage/triage.types';
import type { WatchdogAlertRecordDocument } from '../alerting/types/alerting.types';
import type { NotifyClockKey, NotifyStorePort, OpenAlertCounts, PeriodStats } from './notify.types';

const CLOCK_COLLECTION = 'watchdog_notify_state';
const QUERY_OPTIONS = { maxTimeMS: 20_000, allowDiskUse: true };
const TOP_FAMILIES = 5;
const LISTED_ROWS = 10;

interface ClockRow {
  _id: NotifyClockKey;
  at: Date;
}

interface Counted {
  _id: string | null;
  n: number;
}

interface PeriodFacets {
  outcomes: Counted[];
  addresses: { n: number }[];
  families: Counted[];
  served: { source?: string; summary?: string; detectedAt?: string }[];
}

/** Attack requests: events that carry an HTTP outcome. The watchdog's own self-probe is not one. */
export function attackPipeline(from: Date, to: Date): Document[] {
  return [
    {
      $match: {
        detectedAt: { $gte: from.toISOString(), $lt: to.toISOString() },
        'rawEvidence.outcome': { $exists: true },
        'rawEvidence.kind': { $ne: 'self-probe' },
      },
    },
    ONE_PER_REQUEST_STAGE,
    {
      $facet: {
        outcomes: [{ $group: { _id: '$outcome', n: { $sum: 1 } } }],
        addresses: [{ $group: { _id: '$source' } }, { $count: 'n' }],
        families: [
          { $group: { _id: { $ifNull: ['$family', '$kind'] }, n: { $sum: 1 } } },
          { $sort: { n: -1 } },
          { $limit: TOP_FAMILIES },
        ],
        served: [
          { $match: { outcome: 'served' } },
          { $sort: { detectedAt: -1 } },
          { $limit: LISTED_ROWS },
          { $project: { _id: 0, source: 1, summary: 1, detectedAt: 1 } },
        ],
      },
    },
  ];
}

export function toOutcomeTotals(
  outcomes: readonly Counted[],
): Pick<PeriodStats, 'attackRequests' | 'served' | 'needsReview'> {
  let attackRequests = 0;
  let served = 0;
  let nothing = 0;
  for (const { _id, n } of outcomes) {
    attackRequests += n;
    if (_id === 'served') served += n;
    else if (NO_CONTENT_OUTCOMES.some((outcome) => outcome === _id)) nothing += n;
  }
  return { attackRequests, served, needsReview: attackRequests - served - nothing };
}

type QuietFacts = Pick<WatchdogAlertRecordDocument, 'createdAt' | 'lastSeenAt' | 'outcome'>;

/**
 * Whether a resolve or a running snooze keeps an alert quiet, by the same times as the dashboard's
 * `buildHiddenAlertClauses`: a resolution covers only what was seen up to then, and a snooze also
 * covers later activity unless its outcome needs attention. Decided in code: one query clause per
 * triaged alert made queries take tens of seconds.
 */
export function isQuieted(
  alert: QuietFacts,
  triage: TriageDocument | undefined,
  now: Date,
): boolean {
  if (triage === undefined) return false;
  const seen = alert.lastSeenAt ?? alert.createdAt;
  const { resolution, snooze } = triage;
  if (resolution && seen <= resolution.at) return true;
  if (!snooze || snooze.until <= now) return false;
  return seen <= snooze.at || !ATTENTION_OUTCOMES.some((outcome) => outcome === alert.outcome);
}

/**
 * The alerts a running snooze keeps out of the digest and its early flush. A failed read hides
 * nothing.
 */
export async function loadSnoozedAlertIds(now: Date): Promise<string[]> {
  try {
    const triage = (await getDatabase()).collection<TriageDocument>(TRIAGE_COLLECTION);
    const rows = await triage
      .find({ 'snooze.until': { $gt: now } }, { projection: { snooze: 1 } })
      .toArray();
    if (rows.length === 0) return [];
    // Only the snooze counts here: a resolved alert still joins its digest.
    const snoozes = new Map(
      rows.map(({ _id, snooze }) => [_id, { _id, ...(snooze ? { snooze } : {}) }]),
    );
    const candidates = await (
      await alertsCollection()
    )
      .find(
        { _id: { $in: [...snoozes.keys()] } },
        { projection: { createdAt: 1, lastSeenAt: 1, outcome: 1 } },
      )
      .toArray();
    return candidates
      .filter((alert) => isQuieted(alert, snoozes.get(alert._id), now))
      .map((alert) => alert._id);
  } catch (error) {
    logger.warn({ error: (error as Error).message }, 'loadSnoozedAlertIds: unreadable');
    return [];
  }
}

/** A high alert whose notification time is in the window and that has not been reminded about since. */
export function reminderFilter(notBefore: Date, notAfter: Date): Document {
  const notifiedAt = { $ifNull: ['$emailSentAt', '$createdAt'] };
  return {
    severity: 'high',
    acknowledged: false,
    category: { $ne: 'monitoring-gap' },
    status: { $in: [WATCHDOG_ALERT_STATUS_EMAILED, WATCHDOG_ALERT_STATUS_EMAIL_FAILED] },
    $expr: {
      $and: [
        { $gte: [notifiedAt, notBefore] },
        { $lte: [notifiedAt, notAfter] },
        { $lt: [{ $ifNull: ['$renotifiedAt', new Date(0)] }, notifiedAt] },
      ],
    },
  };
}

async function alertsCollection(): Promise<Collection<WatchdogAlertRecordDocument>> {
  return (await getDatabase()).collection<WatchdogAlertRecordDocument>(
    WATCHDOG_ALERTS_OWN_COLLECTION,
  );
}

async function clockCollection(): Promise<Collection<ClockRow>> {
  return (await getDatabase()).collection<ClockRow>(CLOCK_COLLECTION);
}

export class MongoNotifyStore implements NotifyStorePort {
  async readPeriodStats(from: Date, to: Date): Promise<PeriodStats> {
    const events = await getWatchdogEventsCollection();
    const range = { detectedAt: { $gte: from.toISOString(), $lt: to.toISOString() } };
    const [facets] = await events
      .aggregate<PeriodFacets>(attackPipeline(from, to), QUERY_OPTIONS)
      .toArray();
    // A burst row stands for the bans the collector did not write one by one.
    const [bans] = await events
      .aggregate<{ addresses: { n: number }[]; bursts: { n: number }[] }>(
        [
          {
            $match: {
              ...range,
              'rawEvidence.kind': { $in: ['fail2ban-ban', 'fail2ban-ban-burst'] },
            },
          },
          {
            $facet: {
              addresses: [
                { $match: { 'rawEvidence.kind': 'fail2ban-ban' } },
                { $group: { _id: { $ifNull: ['$rawEvidence.ip', '$source'] } } },
                { $count: 'n' },
              ],
              bursts: [
                { $match: { 'rawEvidence.kind': 'fail2ban-ban-burst' } },
                { $group: { _id: null, n: { $sum: '$rawEvidence.count' } } },
              ],
            },
          },
        ],
        QUERY_OPTIONS,
      )
      .toArray();
    const gaps = { ...range, 'rawEvidence.kind': { $in: [...WATCHDOG_MONITORING_GAP_KINDS] } };
    const latestGaps = await events
      .find(gaps, { maxTimeMS: QUERY_OPTIONS.maxTimeMS })
      .sort({ detectedAt: -1 })
      .limit(LISTED_ROWS)
      .toArray();
    return {
      ...toOutcomeTotals(facets?.outcomes ?? []),
      addresses: facets?.addresses[0]?.n ?? 0,
      banned: (bans?.addresses[0]?.n ?? 0) + (bans?.bursts[0]?.n ?? 0),
      topFamilies: (facets?.families ?? []).map((row) => ({
        name: String(row._id ?? 'unknown'),
        count: row.n,
      })),
      servedRequests: (facets?.served ?? []).map((row) => ({
        source: String(row.source ?? ''),
        summary: String(row.summary ?? ''),
        at: String(row.detectedAt ?? ''),
      })),
      monitoringGaps: await events.countDocuments(gaps, { maxTimeMS: QUERY_OPTIONS.maxTimeMS }),
      gapSummaries: [...new Set(latestGaps.map((row) => String(row['summary'] ?? '')))],
    };
  }

  async readOpenAlertCounts(): Promise<OpenAlertCounts> {
    const alerts = await alertsCollection();
    return {
      open: await alerts.countDocuments({ acknowledged: false }),
      openHigh: await alerts.countDocuments({ acknowledged: false, severity: 'high' }),
    };
  }

  async getLastSent(key: NotifyClockKey): Promise<Date | null> {
    const row = await (await clockCollection()).findOne({ _id: key });
    return row?.at ?? null;
  }

  async setLastSent(key: NotifyClockKey, at: Date): Promise<void> {
    await (await clockCollection()).updateOne({ _id: key }, { $set: { at } }, { upsert: true });
  }

  async hasPendingServedAlert(): Promise<boolean> {
    const snoozed = await loadSnoozedAlertIds(new Date());
    const found = await (
      await alertsCollection()
    ).findOne(
      {
        ...(snoozed.length === 0 ? {} : { _id: { $nin: snoozed } }),
        status: WATCHDOG_ALERT_STATUS_PENDING,
        severity: 'low',
        $or: [{ outcome: 'served' }, { 'outcomeCounts.served': { $gt: 0 } }],
      },
      { projection: { _id: 1 } },
    );
    return found !== null;
  }

  async countSelfTestFailures(since: Date): Promise<number> {
    const events = await getWatchdogEventsCollection();
    return events.countDocuments(
      { detectedAt: { $gte: since.toISOString() }, 'rawEvidence.check': 'self-test' },
      { maxTimeMS: QUERY_OPTIONS.maxTimeMS },
    );
  }

  async claimReminders(
    now: Date,
    notBefore: Date,
    notAfter: Date,
    limit: number,
  ): Promise<WatchdogAlertRecordDocument[]> {
    const alerts = await alertsCollection();
    const filter = reminderFilter(notBefore, notAfter);
    const candidates = await alerts
      .find(filter, {
        projection: { createdAt: 1, lastSeenAt: 1, outcome: 1 },
        maxTimeMS: QUERY_OPTIONS.maxTimeMS,
      })
      .toArray();
    if (candidates.length === 0) return [];
    const triage = (await getDatabase()).collection<TriageDocument>(TRIAGE_COLLECTION);
    const rows = await triage
      .find(
        { _id: { $in: candidates.map((alert) => alert._id) } },
        { projection: { 'resolution.at': 1, snooze: 1 } },
      )
      .toArray();
    const triaged = new Map(rows.map((row) => [row._id, row]));
    const claimed: WatchdogAlertRecordDocument[] = [];
    for (const candidate of candidates) {
      if (claimed.length >= limit) break;
      if (isQuieted(candidate, triaged.get(candidate._id), now)) continue;
      // Marked before sending, so two passes never send it twice; a failed send goes to the outbox.
      const next = await alerts.findOneAndUpdate(
        { ...filter, _id: candidate._id },
        { $set: { renotifiedAt: now } },
        { returnDocument: 'after' },
      );
      if (next !== null) claimed.push(next);
    }
    return claimed;
  }
}
