import { randomUUID } from 'node:crypto';
import type { Collection, Filter } from 'mongodb';
import { foldIntoCampaign, placeInCampaign } from '../../campaign/campaign';
import {
  CAMPAIGN_CANDIDATE_LIMIT,
  CAMPAIGN_MAX_DURATION_MS,
} from '../../campaign/campaign.constants';
import { getCampaignWindowMs } from '../../campaign/config';
import { backfillAlertKinds } from '../../explorer/alert-kind-backfill';
import { loadSnoozedAlertIds } from '../../notify/mongo-notify-store';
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

/** What a recurrence resets on an acknowledged alert so it can notify again. */
const REOPENED_FIELDS = {
  status: WATCHDOG_ALERT_STATUS_PENDING,
  emailSentAt: null,
  digestBatchId: null,
  suppressed: false,
  emailHeld: false,
} as const;

/**
 * Persists and queries this module's `watchdog_alerts` collection: one row per finding whose
 * `recommendedAction` was 'alert' or 'auto-act'. The unique index on `findingId` (ensured by
 * {@link ensureWatchdogAlertIndexes}) is the dedupe gate — see `createIfNew`.
 */
export class WatchdogAlertStore implements WatchdogAlertStorePort {
  constructor(private readonly campaignWindowMs: number = getCampaignWindowMs()) {}

  async ensureIndexes(): Promise<void> {
    const collection = await getAlertsCollection();
    await collection.createIndex({ findingId: 1 }, { unique: true });
    await collection.createIndex({ dedupeKey: 1 }, { sparse: true });
    await collection.createIndex({ status: 1, severity: 1, createdAt: 1 });
    await collection.createIndex({ acknowledged: 1, createdAt: -1 });
    // The three ways an event finds its campaign: probe family, address, path.
    await collection.createIndex({ 'campaign.family': 1, domain: 1, lastSeenAt: 1 });
    await collection.createIndex({ 'campaign.sources': 1, 'campaign.family': 1, lastSeenAt: -1 });
    await collection.createIndex({ 'campaign.paths': 1, 'campaign.family': 1, lastSeenAt: -1 });
    await collection.createIndex({ source: 1, lastSeenAt: -1 });
    logger.debug('WatchdogAlertStore.ensureIndexes: indexes ensured');
    // One pass over alerts stored before they kept their kind. Not awaited: alerting must not wait.
    void backfillAlertKinds().catch((error: unknown) => {
      logger.warn({ error: (error as Error).message }, 'ensureIndexes: alert kind backfill failed');
    });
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
      // Our own work is born `stored`: no send path (immediate, digest, reminder) picks it up.
      status:
        input.ownWorkActor === undefined
          ? WATCHDOG_ALERT_STATUS_PENDING
          : WATCHDOG_ALERT_STATUS_STORED,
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
   * An input with a campaign is folded into its attack run instead (`recordCampaignEvent`).
   */
  async recordEventOccurrence(
    input: WatchdogAlertRecordInput,
  ): Promise<WatchdogEventAlertOutcome | null> {
    const { dedupeKey, lastSeenAt, lastEventId, outcome, explanation } = input;
    if (dedupeKey === undefined || lastSeenAt === undefined || lastEventId === undefined) {
      throw new Error('recordEventOccurrence: input is not event-sourced');
    }
    if (input.campaign !== undefined) {
      return this.recordCampaignEvent(input);
    }
    const collection = await getAlertsCollection();
    const reopenedFields: Partial<WatchdogAlertRecordDocument> =
      input.ownWorkActor === undefined
        ? REOPENED_FIELDS
        : { ...REOPENED_FIELDS, status: WATCHDOG_ALERT_STATUS_STORED };
    const newer = {
      dedupeKey,
      campaign: { $exists: false },
      $or: [{ lastSeenAt: { $lt: lastSeenAt } }, { lastSeenAt, lastEventId: { $lt: lastEventId } }],
    };
    // `outcome` is one of a closed list, so it is safe as a field name.
    const $inc = {
      occurrenceCount: 1,
      ...(outcome === undefined ? {} : { [`outcomeCounts.${outcome}`]: 1 }),
    };
    const $set = {
      // A request alert shows its latest answer.
      ...(outcome === undefined ? {} : { outcome, explanation }),
      lastSeenAt,
      lastEventId,
      acknowledged: false,
      acknowledgedAt: null,
      acknowledgedByUserId: null,
      resolvedReason: null,
    };
    // An acknowledged alert that recurs is a NEW notifiable occurrence: back to PENDING in the same
    // write, so a failure can never leave it open but marked as already sent.
    const acknowledged = await collection.findOneAndUpdate(
      { ...newer, acknowledged: true },
      { $inc, $set: { ...$set, ...reopenedFields } },
      { returnDocument: 'before' },
    );
    const bumped =
      acknowledged ??
      (await collection.findOneAndUpdate(
        { ...newer, acknowledged: false },
        { $inc, $set },
        { returnDocument: 'before' },
      ));
    if (bumped !== null) {
      const reopened = acknowledged !== null;
      const document: WatchdogAlertRecordDocument = {
        ...bumped,
        occurrenceCount: (bumped.occurrenceCount ?? 1) + 1,
        ...(outcome === undefined
          ? {}
          : {
              outcome,
              explanation,
              outcomeCounts: {
                ...bumped.outcomeCounts,
                // eslint-disable-next-line security/detect-object-injection -- a closed list.
                [outcome]: (bumped.outcomeCounts?.[outcome] ?? 0) + 1,
              },
            }),
        lastSeenAt,
        lastEventId,
        acknowledged: false,
        acknowledgedAt: null,
        acknowledgedByUserId: null,
        ...(reopened ? reopenedFields : {}),
      };
      return { document, created: false, reopened };
    }
    const created = await this.createIfNew(input);
    return created === null ? null : { document: created, created: true, reopened: false };
  }

  /**
   * Folds one grouped request into its campaign, or starts one. Safe to repeat: an event already in
   * a campaign, or in a per-path alert written before campaigns existed, returns null.
   */
  private async recordCampaignEvent(
    input: WatchdogAlertRecordInput,
  ): Promise<WatchdogEventAlertOutcome | null> {
    const { campaign, dedupeKey, lastSeenAt, lastEventId, source } = input;
    if (
      campaign === undefined ||
      dedupeKey === undefined ||
      lastSeenAt === undefined ||
      lastEventId === undefined
    ) {
      throw new Error('recordCampaignEvent: input is not a campaign event');
    }
    const collection = await getAlertsCollection();
    const ungrouped = await collection.findOne({
      dedupeKey,
      campaign: { $exists: false },
      $or: [
        { lastSeenAt: { $gt: lastSeenAt } },
        { lastSeenAt, lastEventId: { $gte: lastEventId } },
      ],
    });
    if (ungrouped !== null) {
      return null;
    }
    // A known probe family joins across addresses and paths; otherwise the address or the path must match.
    const tagged = campaign.family !== input.kind;
    // Bounded on both sides: replaying an old backlog must not walk every newer campaign.
    const at = lastSeenAt.getTime();
    const candidates = await collection
      .find({
        'campaign.family': campaign.family,
        domain: input.domain,
        firstSeenAt: { $gte: new Date(at - CAMPAIGN_MAX_DURATION_MS), $lte: lastSeenAt },
        lastSeenAt: {
          $gte: new Date(at - this.campaignWindowMs),
          $lte: new Date(at + CAMPAIGN_MAX_DURATION_MS),
        },
        ...(tagged
          ? {}
          : {
              $or: [
                { 'campaign.sources': source ?? '' },
                { 'campaign.paths': campaign.paths[0] ?? '' },
              ],
            }),
      })
      .sort({ lastSeenAt: -1 })
      .limit(CAMPAIGN_CANDIDATE_LIMIT)
      .toArray();
    const placement = placeInCampaign(candidates, input, this.campaignWindowMs);
    if (placement.type === 'counted') {
      return null;
    }
    if (placement.type === 'new') {
      const created = await this.createIfNew(input);
      return created === null ? null : { document: created, created: true, reopened: false };
    }
    const { alert } = placement;
    const reopened = alert.acknowledged;
    const changes: Partial<WatchdogAlertRecordDocument> = {
      ...foldIntoCampaign(alert, input),
      acknowledged: false,
      acknowledgedAt: null,
      acknowledgedByUserId: null,
      resolvedReason: null,
      ...(reopened ? REOPENED_FIELDS : {}),
    };
    const result = await collection.updateOne(
      { _id: alert._id, lastEventId: alert.lastEventId ?? '' },
      { $set: changes },
    );
    if (result.matchedCount === 0) {
      // Changed under us: throwing makes the poller read this event again.
      throw new Error('recordCampaignEvent: campaign changed while folding');
    }
    return {
      document: { ...alert, ...changes },
      created: false,
      reopened,
      joinedSource: alert.campaign?.sources.includes(source ?? '') !== true,
    };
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
    // A snoozed alert stays pending, and joins the first digest after its snooze ends.
    const snoozed = await loadSnoozedAlertIds(new Date());
    return this.claimBatch(
      { severity: 'low', ...(snoozed.length === 0 ? {} : { _id: { $nin: snoozed } }) },
      digestBatchId,
      maxBatchSize,
    );
  }

  async claimHeldBatch(batchId: string): Promise<WatchdogAlertRecordDocument[]> {
    return this.claimBatch(
      { severity: 'high', emailHeld: true, acknowledged: false },
      batchId,
      WATCHDOG_ALERT_DIGEST_MAX_BATCH_SIZE,
    );
  }

  async listPendingHigh(limit: number): Promise<WatchdogAlertRecordDocument[]> {
    const collection = await getAlertsCollection();
    return collection
      .find({
        status: WATCHDOG_ALERT_STATUS_PENDING,
        severity: 'high',
        acknowledged: false,
        emailHeld: { $ne: true },
      })
      .sort({ createdAt: 1 })
      .limit(limit)
      .toArray();
  }

  async holdForSummary(id: string): Promise<void> {
    const collection = await getAlertsCollection();
    await collection.updateOne(
      { _id: id, status: WATCHDOG_ALERT_STATUS_PENDING },
      { $set: { emailHeld: true } },
    );
  }

  async markSuppressed(id: string): Promise<void> {
    const collection = await getAlertsCollection();
    await collection.updateOne(
      { _id: id, status: WATCHDOG_ALERT_STATUS_PENDING },
      { $set: { status: WATCHDOG_ALERT_STATUS_STORED, suppressed: true } },
    );
  }

  async releaseSuppressed(id: string): Promise<void> {
    const collection = await getAlertsCollection();
    await collection.updateOne(
      { _id: id, status: WATCHDOG_ALERT_STATUS_STORED, suppressed: true },
      { $set: { status: WATCHDOG_ALERT_STATUS_PENDING, suppressed: false } },
    );
  }

  private async claimBatch(
    which: Filter<WatchdogAlertRecordDocument>,
    digestBatchId: string,
    maxBatchSize: number,
  ): Promise<WatchdogAlertRecordDocument[]> {
    const collection = await getAlertsCollection();
    const candidates = await collection
      .find({ ...which, status: WATCHDOG_ALERT_STATUS_PENDING }, { projection: { _id: 1 } })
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
    logger.info({ digestBatchId, claimed: claimed.length }, 'claimBatch: claimed');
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
