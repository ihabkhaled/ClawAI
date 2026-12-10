import { randomUUID } from 'node:crypto';
import type { Collection, Document } from 'mongodb';
import { WATCHDOG_ALERTS_OWN_COLLECTION } from '../alerting/constants/alerting.constants';
import type { WatchdogAlertRecordDocument } from '../alerting/types/alerting.types';
import { getDatabase, WATCHDOG_EVENTS_COLLECTION } from '../shared/mongo-client';
import {
  ACTIVE_SUPPRESSIONS_CAP,
  FALSE_POSITIVE_SCAN_CAP,
  NOTES_PER_ALERT_CAP,
  SUPPRESSIONS_COLLECTION,
  SUPPRESSIONS_LIST_CAP,
  TRIAGE_AUDIT_COLLECTION,
  TRIAGE_COLLECTION,
} from './triage.constants';
import type { SuppressionRule, TriageDocument, TriageRepositoryPort } from './triage.types';

type SuppressionDocument = Omit<SuppressionRule, 'id'> & { _id: string };

async function collection<T extends Document>(name: string): Promise<Collection<T>> {
  const database = await getDatabase();
  return database.collection<T>(name);
}

const alerts = (): Promise<Collection<WatchdogAlertRecordDocument>> =>
  collection<WatchdogAlertRecordDocument>(WATCHDOG_ALERTS_OWN_COLLECTION);
const triage = (): Promise<Collection<TriageDocument>> =>
  collection<TriageDocument>(TRIAGE_COLLECTION);
const suppressions = (): Promise<Collection<SuppressionDocument>> =>
  collection<SuppressionDocument>(SUPPRESSIONS_COLLECTION);

const toRule = ({ _id, ...rest }: SuppressionDocument): SuppressionRule => ({ id: _id, ...rest });

function firstPattern(rawEvidence: unknown): string | null {
  const evidence = (rawEvidence as { evidence?: { matches?: unknown } } | undefined)?.evidence;
  const matches = evidence?.matches;
  if (!Array.isArray(matches)) return null;
  const pattern = (matches[0] as { pattern?: unknown } | undefined)?.pattern;
  return typeof pattern === 'string' ? pattern : null;
}

export const mongoTriageRepository: TriageRepositoryPort = {
  async findAlert(id) {
    const alert = await (await alerts()).findOne({ _id: id });
    if (alert === null) return null;
    const event =
      alert.lastEventId === undefined
        ? null
        : await (await collection(WATCHDOG_EVENTS_COLLECTION)).findOne({ id: alert.lastEventId });
    return { kind: alert.kind ?? 'unknown', pattern: firstPattern(event?.['rawEvidence']) };
  },

  async findTriage(alertId) {
    return (await triage()).findOne({ _id: alertId });
  },

  async addNote(alertId, note) {
    const updated = await (
      await triage()
    ).findOneAndUpdate(
      { _id: alertId },
      { $push: { notes: { $each: [note], $slice: -NOTES_PER_ALERT_CAP } } },
      { upsert: true, returnDocument: 'after' },
    );
    return updated?.notes ?? [note];
  },

  async setSnooze(alertId, snooze) {
    await (await triage()).updateOne({ _id: alertId }, { $set: { snooze } }, { upsert: true });
  },

  async setResolution(alertId, resolution) {
    await (await triage()).updateOne({ _id: alertId }, { $set: { resolution } }, { upsert: true });
  },

  async acknowledgeAlerts(ids, adminId, at) {
    const result = await (
      await alerts()
    ).updateMany(
      { _id: { $in: ids }, acknowledged: false },
      { $set: { acknowledged: true, acknowledgedAt: at, acknowledgedByUserId: adminId } },
    );
    return result.modifiedCount;
  },

  async listFalsePositives() {
    const documents = await (
      await triage()
    )
      .find({ 'resolution.resolution': 'false-positive' })
      .sort({ 'resolution.at': -1 })
      .limit(FALSE_POSITIVE_SCAN_CAP)
      .toArray();
    return documents.flatMap((document) => document.resolution ?? []);
  },

  async listSuppressions() {
    const documents = await (
      await suppressions()
    )
      .find({})
      .sort({ createdAt: -1 })
      .limit(SUPPRESSIONS_LIST_CAP)
      .toArray();
    return documents.map(toRule);
  },

  async listActiveSuppressions(now) {
    const documents = await (
      await suppressions()
    )
      .find({ revokedAt: null, expiresAt: { $gt: now } })
      .limit(ACTIVE_SUPPRESSIONS_CAP)
      .toArray();
    return documents.map(toRule);
  },

  async insertSuppression({ id, ...rest }) {
    await (await suppressions()).insertOne({ _id: id, ...rest });
  },

  async findSuppression(id) {
    const document = await (await suppressions()).findOne({ _id: id });
    return document === null ? null : toRule(document);
  },

  async revokeSuppression(id, adminId, at) {
    const document = await (
      await suppressions()
    ).findOneAndUpdate(
      { _id: id, revokedAt: null },
      { $set: { revokedAt: at, revokedBy: adminId } },
      { returnDocument: 'after' },
    );
    return document === null ? null : toRule(document);
  },

  async addSuppressionHit(id) {
    await (await suppressions()).updateOne({ _id: id }, { $inc: { hits: 1 } });
  },

  async recordAudit(entry) {
    await (await collection(TRIAGE_AUDIT_COLLECTION)).insertOne({ ...entry, id: randomUUID() });
  },
};
