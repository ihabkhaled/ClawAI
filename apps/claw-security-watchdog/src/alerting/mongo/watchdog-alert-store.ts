import { randomUUID } from 'node:crypto';
import type { Collection } from 'mongodb';
import { getDatabase } from '../../shared/mongo-client';
import { logger } from '../../shared/logger';
import {
  MONGO_DUPLICATE_KEY_ERROR_CODE,
  WATCHDOG_ALERT_DIGEST_MAX_BATCH_SIZE,
  WATCHDOG_ALERT_STATUS_DIGESTED,
  WATCHDOG_ALERT_STATUS_EMAIL_FAILED,
  WATCHDOG_ALERT_STATUS_STORED,
  WATCHDOG_ALERT_STATUS_DIGESTING,
  WATCHDOG_ALERT_STATUS_EMAILED,
  WATCHDOG_ALERT_STATUS_PENDING,
  WATCHDOG_ALERTS_OWN_COLLECTION,
  WATCHDOG_MONITORING_GAP_RESOLVED_REASON,
  WATCHDOG_SYSTEM_USER_ID,
} from '../constants/alerting.constants';
import type {
  WatchdogAlertRecordDocument,
  WatchdogAlertRecordInput,
  WatchdogEventAlertOutcome,
} from '../types/alerting.types';
import type { WatchdogAlertStorePort } from '../types/ports.types';

/**
 * This module's own collection — `src/shared/mongo-client.ts` exposes `watchdog_events`,
 * `watchdog_findings` and `watchdog_actions` only, so alerting reaches its own collection
 * through the shared `getDatabase()` export instead of a fourth collection getter the skeleton
 * does not define (see the note in `constants/alerting.constants.ts`).
 */
async function getAlertsCollection(): Promise<Collection<WatchdogAlertRecordDocument>> {
  const database = await getDatabase();
  return database.collection<WatchdogAlertRecordDocument>(WATCHDOG_ALERTS_OWN_COLLECTION);
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === MONGO_DUPLICATE_KEY_ERROR_CODE
  );
}

/**
 * Persists and queries this module's `watchdog_alerts` collection: one row per finding whose
 * `recommendedAction` was 'alert' or 'auto-act'. The unique index on `findingId` (ensured by
 * {@link ensureWatchdogAlertIndexes}) is the dedupe gate — see `createIfNew`.
 */
export class WatchdogAlertStore implements WatchdogAlertStorePort {
  async ensureIndexes(): Promise<void> {
    const collection = await getAlertsCollection();
    await collection.createIndex({ findingId: 1 }, { unique: true });
    await collection.createIndex({ dedupeKey: 1 }, { sparse: true });
    await collection.createIndex({ status: 1, severity: 1, createdAt: 1 });
    await collection.createIndex({ acknowledged: 1, createdAt: -1 });
    logger.debug('WatchdogAlertStore.ensureIndexes: indexes ensured');
  }

  /**
   * Inserts a new alert record for a finding, or returns null when one already exists. This is
   * the ONLY dedupe gate: the unique index on `findingId` makes "already recorded" authoritative
   * even across a resumed change stream re-delivering an insert it already handled, or the
   * change-stream and the polling fallback both observing the same finding during a handover.
   */
  async createIfNew(input: WatchdogAlertRecordInput): Promise<WatchdogAlertRecordDocument | null> {
    logger.debug(
      { findingId: input.findingId, severity: input.severity },
      'createIfNew: attempting',
    );
    const collection = await getAlertsCollection();
    const document: WatchdogAlertRecordDocument = {
      ...input,
      _id: randomUUID(),
      status: WATCHDOG_ALERT_STATUS_PENDING,
      emailSentAt: null,
      digestBatchId: null,
      acknowledged: false,
      acknowledgedAt: null,
      acknowledgedByUserId: null,
      createdAt: new Date(),
    };
    try {
      await collection.insertOne(document);
      logger.info(
        { findingId: input.findingId, severity: input.severity },
        'createIfNew: recorded',
      );
      return document;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        logger.debug({ findingId: input.findingId }, 'createIfNew: already recorded, skipping');
        return null;
      }
      logger.error(
        { findingId: input.findingId, error: (error as Error).message },
        'createIfNew: insert failed',
      );
      throw error;
    }
  }

  /**
   * Folds one event into the single alert for its dedupe key. Idempotent by event order: a bump
   * only applies when the event sorts strictly after the alert's (lastSeenAt, lastEventId), so a
   * restart re-reading the backlog cannot double count. A recurrence reopens an acknowledged alert.
   */
  async recordEventOccurrence(
    input: WatchdogAlertRecordInput,
  ): Promise<WatchdogEventAlertOutcome | null> {
    const { dedupeKey, lastSeenAt, lastEventId } = input;
    if (dedupeKey === undefined || lastSeenAt === undefined || lastEventId === undefined) {
      throw new Error('recordEventOccurrence: input is not event-sourced');
    }
    const collection = await getAlertsCollection();
    const bumped = await collection.findOneAndUpdate(
      {
        dedupeKey,
        $or: [
          { lastSeenAt: { $lt: lastSeenAt } },
          { lastSeenAt, lastEventId: { $lt: lastEventId } },
        ],
      },
      {
        $inc: { occurrenceCount: 1 },
        $set: {
          lastSeenAt,
          lastEventId,
          acknowledged: false,
          acknowledgedAt: null,
          acknowledgedByUserId: null,
          resolvedReason: null,
        },
      },
      { returnDocument: 'before' },
    );
    if (bumped !== null) {
      // An acknowledged alert that recurs is a NEW notifiable occurrence: back to PENDING so the
      // dispatcher can email it again (never silenced for good by one ack).
      const reopened = bumped.acknowledged === true;
      if (reopened) {
        await collection.updateOne(
          { _id: bumped._id },
          {
            $set: { status: WATCHDOG_ALERT_STATUS_PENDING, emailSentAt: null, digestBatchId: null },
          },
        );
      }
      const document: WatchdogAlertRecordDocument = {
        ...bumped,
        occurrenceCount: (bumped.occurrenceCount ?? 1) + 1,
        lastSeenAt,
        lastEventId,
        acknowledged: false,
        acknowledgedAt: null,
        acknowledgedByUserId: null,
        ...(reopened
          ? { status: WATCHDOG_ALERT_STATUS_PENDING, emailSentAt: null, digestBatchId: null }
          : {}),
      };
      return { document, created: false, reopened };
    }
    const created = await this.createIfNew(input);
    return created === null ? null : { document: created, created: true, reopened: false };
  }

  /**
   * Atomically moves a PENDING alert to EMAILED. Returns null when it was already claimed
   * (already emailed, or swept into a digest batch), so a caller never sends a second email for
   * the same alert.
   */
  async claimForImmediateEmail(id: string): Promise<WatchdogAlertRecordDocument | null> {
    const collection = await getAlertsCollection();
    const result = await collection.findOneAndUpdate(
      { _id: id, status: WATCHDOG_ALERT_STATUS_PENDING },
      { $set: { status: WATCHDOG_ALERT_STATUS_EMAILED, emailSentAt: new Date() } },
      { returnDocument: 'after' },
    );
    if (result === null) {
      logger.warn({ id }, 'claimForImmediateEmail: was not pending, skipping send');
    }
    return result;
  }

  /**
   * Claims up to `maxBatchSize` PENDING low-severity alerts for one digest batch. Two-phase
   * (select ids, then conditional updateMany) because Mongo has no atomic "claim N documents"
   * primitive; the narrow race window between the two steps can only ADD an alert to a slightly
   * larger batch, never duplicate a send — the second step's filter still requires
   * `status: 'pending'`.
   */
  async claimLowSeverityDigestBatch(
    digestBatchId: string,
    maxBatchSize: number = WATCHDOG_ALERT_DIGEST_MAX_BATCH_SIZE,
  ): Promise<WatchdogAlertRecordDocument[]> {
    const collection = await getAlertsCollection();
    const candidates = await collection
      .find({ status: WATCHDOG_ALERT_STATUS_PENDING, severity: 'low' }, { projection: { _id: 1 } })
      .sort({ createdAt: 1 })
      .limit(maxBatchSize)
      .toArray();
    if (candidates.length === 0) {
      return [];
    }
    const ids = candidates.map((candidate) => candidate._id);
    await collection.updateMany(
      { _id: { $in: ids }, status: WATCHDOG_ALERT_STATUS_PENDING },
      { $set: { status: WATCHDOG_ALERT_STATUS_DIGESTING, digestBatchId } },
    );
    const claimed = await collection.find({ _id: { $in: ids }, digestBatchId }).toArray();
    logger.info({ digestBatchId, claimed: claimed.length }, 'claimLowSeverityDigestBatch: claimed');
    return claimed;
  }

  async resolveStaleMonitoringGaps(olderThan: Date): Promise<number> {
    const collection = await getAlertsCollection();
    const result = await collection.updateMany(
      { category: 'monitoring-gap', acknowledged: false, lastSeenAt: { $lt: olderThan } },
      {
        $set: {
          acknowledged: true,
          acknowledgedAt: new Date(),
          acknowledgedByUserId: WATCHDOG_SYSTEM_USER_ID,
          resolvedReason: WATCHDOG_MONITORING_GAP_RESOLVED_REASON,
        },
      },
    );
    return result.modifiedCount;
  }

  async markEmailOutcome(id: string, status: 'stored' | 'email-failed'): Promise<void> {
    const collection = await getAlertsCollection();
    await collection.updateOne(
      { _id: id, status: WATCHDOG_ALERT_STATUS_EMAILED },
      {
        $set: {
          status:
            status === 'stored' ? WATCHDOG_ALERT_STATUS_STORED : WATCHDOG_ALERT_STATUS_EMAIL_FAILED,
          emailSentAt: null,
        },
      },
    );
  }

  async markDigestSent(digestBatchId: string, sent = true): Promise<void> {
    const collection = await getAlertsCollection();
    await collection.updateMany(
      { digestBatchId, status: WATCHDOG_ALERT_STATUS_DIGESTING },
      { $set: { status: sent ? WATCHDOG_ALERT_STATUS_DIGESTED : WATCHDOG_ALERT_STATUS_STORED } },
    );
    logger.info({ digestBatchId }, 'markDigestSent: batch marked digested');
  }

  async listUnread(limit: number): Promise<WatchdogAlertRecordDocument[]> {
    const collection = await getAlertsCollection();
    return collection.find({ acknowledged: false }).sort({ createdAt: -1 }).limit(limit).toArray();
  }

  async acknowledge(id: string, userId: string): Promise<WatchdogAlertRecordDocument | null> {
    const collection = await getAlertsCollection();
    const result = await collection.findOneAndUpdate(
      { _id: id },
      {
        $set: {
          acknowledged: true,
          acknowledgedAt: new Date(),
          acknowledgedByUserId: userId,
        },
      },
      { returnDocument: 'after' },
    );
    if (result === null) {
      logger.warn({ id }, 'acknowledge: not found');
    } else {
      logger.info({ id, userId }, 'acknowledge: acknowledged');
    }
    return result;
  }
}
