import type { AnyBulkWriteOperation, Document } from 'mongodb';
import { WATCHDOG_ALERTS_OWN_COLLECTION } from '../alerting/constants/alerting.constants';
import { logger } from '../shared/logger';
import { getDatabase, getWatchdogEventsCollection } from '../shared/mongo-client';
import { readProbeFamily } from './alert-detail';
import { effectiveKind } from './classify-verdict';

export const BACKFILL_STATE_COLLECTION = 'watchdog_poller_state';
export const BACKFILL_STATE_ID = 'alert-kind-backfill';
const BACKFILL_BATCH_SIZE = 1_000;

interface AlertRow {
  _id: string;
  lastEventId: string;
}

function updateFor(
  alert: AlertRow,
  event: Document | undefined,
): AnyBulkWriteOperation<AlertRow>[] {
  const evidence = event?.['rawEvidence'] as Record<string, unknown> | undefined;
  const kind = effectiveKind(evidence);
  const detail = evidence?.['evidence'] as { probeFamily?: unknown } | undefined;
  const { probeFamily } = readProbeFamily(detail?.probeFamily);
  const $set = {
    ...(kind === '' ? {} : { kind }),
    ...(probeFamily === undefined ? {} : { probeFamily }),
  };
  return Object.keys($set).length === 0
    ? []
    : [{ updateOne: { filter: { _id: alert._id }, update: { $set } } }];
}

/**
 * Copies kind and probe family from each old alert's last event onto the alert, so the alerts
 * search no longer looks up an event per matching alert. One pass in `_id` order, then recorded as
 * done: every alert written since stores its own kind.
 */
export async function backfillAlertKinds(): Promise<number> {
  const database = await getDatabase();
  const state = database.collection<{ _id: string }>(BACKFILL_STATE_COLLECTION);
  if ((await state.findOne({ _id: BACKFILL_STATE_ID })) !== null) return 0;
  const alerts = database.collection<AlertRow>(WATCHDOG_ALERTS_OWN_COLLECTION);
  const events = await getWatchdogEventsCollection();
  await events.createIndex({ id: 1 });
  let after = '';
  let updated = 0;
  for (;;) {
    const batch = await alerts
      .find(
        { _id: { $gt: after }, kind: { $exists: false }, lastEventId: { $exists: true } },
        { projection: { lastEventId: 1 } },
      )
      .sort({ _id: 1 })
      .limit(BACKFILL_BATCH_SIZE)
      .toArray();
    const last = batch.at(-1);
    if (last === undefined) break;
    after = last._id;
    const found = await events
      .find(
        { id: { $in: batch.map((alert) => alert.lastEventId) } },
        {
          projection: {
            id: 1,
            'rawEvidence.kind': 1,
            'rawEvidence.detectorKind': 1,
            'rawEvidence.evidence.probeFamily': 1,
          },
        },
      )
      .toArray();
    const byId = new Map(found.map((event) => [String(event['id']), event]));
    const updates = batch.flatMap((alert) => updateFor(alert, byId.get(alert.lastEventId)));
    if (updates.length > 0) updated += (await alerts.bulkWrite(updates)).modifiedCount;
  }
  await state.insertOne({ _id: BACKFILL_STATE_ID });
  logger.info({ updated }, 'alert kind backfill done');
  return updated;
}
