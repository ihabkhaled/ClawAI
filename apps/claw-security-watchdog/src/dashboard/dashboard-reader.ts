import type { Document } from 'mongodb';
import { WATCHDOG_ALERTS_OWN_COLLECTION } from '../alerting/constants/alerting.constants';
import type { MongoStage } from '../explorer/events-query';
import type { InsightsWindow } from '../explorer/explorer.types';
import { ensureExplorerIndexes } from '../explorer/mongo-explorer';
import { getSelfTestStatus } from '../self-test/run-self-test';
import { getDatabase, getWatchdogEventsCollection } from '../shared/mongo-client';
import { logger } from '../shared/logger';
import { TRIAGE_COLLECTION } from '../triage/triage.constants';
import type { TriageDocument } from '../triage/triage.types';
import { DASHBOARD_QUERY_MAX_TIME_MS, HIDDEN_ALERTS_LIMIT } from './dashboard.constants';
import {
  buildAcknowledgementsPipeline,
  buildBanStatePipeline,
  buildFamiliesPipeline,
  buildHiddenAlertClauses,
  buildHiddenAlertsFilter,
  buildHourOfDayPipeline,
  buildNeedsAttentionPipeline,
  buildOutcomeTotalsPipeline,
  buildTopAttackersPipeline,
  SELF_TEST_FAILURE_FILTER,
  SELF_TEST_OK_FILTER,
} from './dashboard-query';
import type {
  AckRow,
  AttackerRow,
  AttentionRow,
  DashboardRaw,
  DashboardReaderPort,
  FamilyRow,
  HourRow,
  OutcomeRow,
} from './dashboard.types';

/** A group over a flood of sources may pass Mongo's in-memory limit, so it may spill to disk. */
const OPTIONS = { maxTimeMS: DASHBOARD_QUERY_MAX_TIME_MS, allowDiskUse: true };

async function events<TRow extends Document>(pipeline: MongoStage[]): Promise<TRow[]> {
  const collection = await getWatchdogEventsCollection();
  return collection.aggregate<TRow>(pipeline, OPTIONS).toArray();
}

async function alerts<TRow extends Document>(pipeline: MongoStage[]): Promise<TRow[]> {
  const database = await getDatabase();
  return database
    .collection(WATCHDOG_ALERTS_OWN_COLLECTION)
    .aggregate<TRow>(pipeline, OPTIONS)
    .toArray();
}

/** A failed lookup hides nothing: showing a handled alert again is better than losing an open one. */
async function hiddenAlertClauses(now: Date): Promise<Record<string, unknown>[]> {
  try {
    const database = await getDatabase();
    const rows = await database
      .collection<TriageDocument>(TRIAGE_COLLECTION)
      .find(buildHiddenAlertsFilter(now), { projection: { 'resolution.at': 1, snooze: 1 } })
      .limit(HIDDEN_ALERTS_LIMIT)
      .maxTimeMS(DASHBOARD_QUERY_MAX_TIME_MS)
      .toArray();
    return buildHiddenAlertClauses(rows, now);
  } catch (error: unknown) {
    logger.warn({ err: error }, 'dashboard: triage lookup failed, no alert is hidden');
    return [];
  }
}

async function latestEventAt(filter: Record<string, unknown>): Promise<string | null> {
  const collection = await getWatchdogEventsCollection();
  const [row] = await collection
    .find(filter, { projection: { _id: 0, detectedAt: 1 } })
    .sort({ detectedAt: -1 })
    .limit(1)
    .maxTimeMS(DASHBOARD_QUERY_MAX_TIME_MS)
    .toArray();
  const at: unknown = row?.['detectedAt'];
  return typeof at === 'string' ? at : null;
}

/** Read-only. A failed query fails the whole request: a partly empty dashboard would read as calm. */
export class MongoDashboardReader implements DashboardReaderPort {
  async read(window: InsightsWindow, now: Date): Promise<DashboardRaw> {
    await ensureExplorerIndexes();
    const [outcomes, attackers, families, hours, attention, acknowledgements] = await Promise.all([
      events<OutcomeRow & Document>(buildOutcomeTotalsPipeline(window, now)),
      events<AttackerRow & Document>(buildTopAttackersPipeline(window, now)),
      events<FamilyRow & Document>(buildFamiliesPipeline(window, now)),
      events<HourRow & Document>(buildHourOfDayPipeline(window, now)),
      hiddenAlertClauses(now).then((hidden) =>
        alerts<AttentionRow & Document>(buildNeedsAttentionPipeline(hidden)),
      ),
      alerts<AckRow & Document>(buildAcknowledgementsPipeline(window, now)),
    ]);
    const sources = attackers.map((row) => row.source);
    const banned =
      sources.length === 0 ? [] : await events<{ source: string }>(buildBanStatePipeline(sources));
    return {
      outcomes,
      attackers,
      bannedSources: banned.map((row) => row.source),
      families,
      hours,
      attention,
      acknowledgements,
      selfTest: {
        lastOkAt: await latestEventAt(SELF_TEST_OK_FILTER),
        lastFailedAt: await latestEventAt(SELF_TEST_FAILURE_FILTER),
        // Measured by the running self-test, so null until its first run after a restart.
        logToAlertSeconds: getSelfTestStatus().logToAlertSeconds,
      },
    };
  }
}
