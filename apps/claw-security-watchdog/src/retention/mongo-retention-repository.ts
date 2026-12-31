/**
 * Real Mongo-backed `RetentionRepository` implementations, one per
 * collection this service owns (`shared/mongo-client.ts`).
 *
 * The collections do not share a timestamp field name —
 * `watchdog_events` / `watchdog_findings` use `detectedAt`
 * (`WatchdogEventRecord`, `WatchdogFindingDocument` in `auto-action/types.ts`),
 * `watchdog_actions` uses `decidedAt` (`AutoActionAuditRecord` in
 * `auto-action/watchdog-actions-repository.ts`). Each adapter below maps its
 * collection's real timestamp field to the generic `occurredAt` the
 * retention job works with, so `retention-job.ts` never needs to know this
 * detail. Documents are matched and deleted by their application-assigned
 * `id` field (every record in this service carries one), never by Mongo's
 * own `_id`, so this stays correct however the writer chose to set `_id`.
 * The exceptions are `watchdog_alerts` and `watchdog_alert_triage`, whose
 * string `_id` IS the application id.
 *
 * An alert ages from when it was last seen, a triage record from its latest
 * change (a snooze counts until it ends), a triage audit row from `at`.
 */
import type { Collection, Document, Filter } from 'mongodb';

import { WATCHDOG_ALERTS_OWN_COLLECTION } from '../alerting/constants/alerting.constants';
import { EVIDENCE_COLLECTION } from '../evidence/evidence.constants';
import {
  getDatabase,
  getWatchdogActionsCollection,
  getWatchdogEventsCollection,
  getWatchdogFindingsCollection,
} from '../shared/mongo-client';
import { TRIAGE_AUDIT_COLLECTION, TRIAGE_COLLECTION } from '../triage/triage.constants';
import type { RetainedRecord, RetentionRepository, WatchdogCollection } from './types';

interface TimestampedDocument extends Document {
  id: string;
}

/**
 * Matches rows whose timestamp is before `cutoff`, whether it was stored as a
 * BSON Date (findings, actions) or as an ISO string (events). Mongo's `$lt`
 * never matches across types, so each type needs its own branch (these use the
 * index). `$expr` then compares the real instant, so a string with a UTC offset
 * is never expired early. A value that cannot be read as a date is kept.
 */
export function buildExpiredFilter(field: string, cutoff: Date): Document {
  const asDate = { $convert: { input: `$${field}`, to: 'date', onError: cutoff, onNull: cutoff } };
  return {
    $or: [{ [field]: { $lt: cutoff } }, { [field]: { $lt: cutoff.toISOString() } }],
    $expr: { $lt: [asDate, cutoff] },
  };
}

/** Matches documents whose computed time is before `cutoff`; one with no readable time is kept. */
export function buildExpiredByExpression(expression: Document, cutoff: Date): Document {
  const asDate = { $convert: { input: expression, to: 'date', onError: cutoff, onNull: cutoff } };
  return { $expr: { $lt: [asDate, cutoff] } };
}

const ALERT_LAST_SEEN = { $ifNull: ['$lastSeenAt', '$createdAt'] };
const TRIAGE_LAST_CHANGE = {
  $max: ['$resolution.at', '$snooze.at', '$snooze.until', { $max: '$notes.at' }],
};

/**
 * Generic adapter: given a getter for the real collection and the name of
 * its timestamp field, satisfies `RetentionRepository` without duplicating
 * the find/delete logic three times.
 */
class CollectionRetentionRepository implements RetentionRepository {
  constructor(
    public readonly collection: WatchdogCollection,
    private readonly getCollection: () => Promise<Collection<TimestampedDocument>>,
    private readonly timestampField: string,
  ) {}

  async findOlderThan(cutoff: Date, limit: number): Promise<RetainedRecord[]> {
    const collection = await this.getCollection();
    const filter = buildExpiredFilter(this.timestampField, cutoff) as Filter<TimestampedDocument>;
    const documents = await collection
      .find(filter)
      .sort({ [this.timestampField]: 1 })
      .limit(limit)
      .toArray();

    return documents.map((document) => this.toRetainedRecord(document));
  }

  async deleteByIds(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const collection = await this.getCollection();
    await collection.deleteMany({ id: { $in: ids } } as Filter<TimestampedDocument>);
  }

  private toRetainedRecord(document: TimestampedDocument): RetainedRecord {
    const occurredAtRaw = document[this.timestampField];
    const occurredAt =
      occurredAtRaw instanceof Date ? occurredAtRaw : new Date(String(occurredAtRaw));
    // Drop Mongo's own `_id` (an ObjectId doesn't serialize usefully into the
    // archived JSONL) and keep every application field, including the
    // original timestamp under its real name, plus the generic `occurredAt`
    // the retention job itself reads.
    const { _id, ...rest } = document as TimestampedDocument & { _id?: unknown };
    return { ...rest, occurredAt };
  }
}

/** For a collection keyed by its own string `_id`, aged by a computed time. */
class KeyedRetentionRepository implements RetentionRepository {
  constructor(
    public readonly collection: WatchdogCollection,
    private readonly lastActivity: Document,
  ) {}

  async findOlderThan(cutoff: Date, limit: number): Promise<RetainedRecord[]> {
    const documents = await (
      await this.open()
    )
      .find(buildExpiredByExpression(this.lastActivity, cutoff))
      .limit(limit)
      .toArray();
    // The query already decided the age; the job only needs the id and a time to archive.
    return documents.map((document) => ({ ...document, id: document._id, occurredAt: cutoff }));
  }

  async deleteByIds(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await (await this.open()).deleteMany({ _id: { $in: ids } });
  }

  private async open(): Promise<Collection<{ _id: string }>> {
    return (await getDatabase()).collection<{ _id: string }>(this.collection);
  }
}

export function createWatchdogAlertsRetentionRepository(): RetentionRepository {
  return new KeyedRetentionRepository(WATCHDOG_ALERTS_OWN_COLLECTION, ALERT_LAST_SEEN);
}

export function createWatchdogTriageRetentionRepository(): RetentionRepository {
  return new KeyedRetentionRepository(TRIAGE_COLLECTION, TRIAGE_LAST_CHANGE);
}

export function createWatchdogTriageAuditRetentionRepository(): RetentionRepository {
  return new CollectionRetentionRepository(
    TRIAGE_AUDIT_COLLECTION,
    async () => (await getDatabase()).collection<TimestampedDocument>(TRIAGE_AUDIT_COLLECTION),
    'at',
  );
}

export function createWatchdogEventsRetentionRepository(): RetentionRepository {
  return new CollectionRetentionRepository(
    'watchdog_events',
    getWatchdogEventsCollection,
    'detectedAt',
  );
}

export function createWatchdogFindingsRetentionRepository(): RetentionRepository {
  return new CollectionRetentionRepository(
    'watchdog_findings',
    getWatchdogFindingsCollection,
    'detectedAt',
  );
}

export function createWatchdogActionsRetentionRepository(): RetentionRepository {
  return new CollectionRetentionRepository(
    'watchdog_actions',
    getWatchdogActionsCollection,
    'decidedAt',
  );
}

export function createWatchdogEvidenceRetentionRepository(): RetentionRepository {
  return new KeyedRetentionRepository(EVIDENCE_COLLECTION, { $ifNull: ['$createdAt', null] });
}

/** Every repository, in the order the retention job processes them. */
export function createDefaultRetentionRepositories(): RetentionRepository[] {
  return [
    createWatchdogEventsRetentionRepository(),
    createWatchdogFindingsRetentionRepository(),
    createWatchdogActionsRetentionRepository(),
    createWatchdogAlertsRetentionRepository(),
    createWatchdogTriageRetentionRepository(),
    createWatchdogTriageAuditRetentionRepository(),
    createWatchdogEvidenceRetentionRepository(),
  ];
}
