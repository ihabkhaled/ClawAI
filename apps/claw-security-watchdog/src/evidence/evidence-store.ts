import type { Collection } from 'mongodb';

import { getDatabase } from '../shared/mongo-client';
import { EVIDENCE_COLLECTION } from './evidence.constants';
import type { AlertEvidenceDocument, EvidenceStorePort } from './evidence.types';

export class MongoEvidenceStore implements EvidenceStorePort {
  /** The first snapshot of an alert: a second one for the same id changes nothing. */
  async insert(document: AlertEvidenceDocument): Promise<void> {
    const { _id, ...rest } = document;
    await (await this.open()).updateOne({ _id }, { $setOnInsert: rest }, { upsert: true });
  }

  /**
   * A reopened alert: the fresh snapshot replaces the row even mid-collection. The row is written
   * back as `pending` with no claim, so the run already collecting is no longer matched by
   * `finish` and its late result is dropped. An earlier take time is carried over so the cap
   * still sees it.
   */
  async replace(document: AlertEvidenceDocument): Promise<void> {
    const { _id, ...rest } = document;
    await (await this.open()).replaceOne({ _id }, rest, { upsert: true });
  }

  /**
   * Takes since `since`, for the hourly cap: one per take, not per row. A row without `takenAt`
   * was written before that field existed, so it counts once by `createdAt` unless it was skipped.
   */
  async countSince(since: Date): Promise<number> {
    const collection = await this.open();
    const [counted] = await collection
      .aggregate<{ total: number }>([
        { $unwind: { path: '$takenAt', preserveNullAndEmptyArrays: true } },
        {
          $match: {
            $or: [
              { takenAt: { $gte: since } },
              {
                takenAt: { $exists: false },
                createdAt: { $gte: since },
                state: { $ne: 'skipped' },
              },
            ],
          },
        },
        { $count: 'total' },
      ])
      .toArray();
    return counted?.total ?? 0;
  }

  /** Takes over an expired claim, bumping `attempts` so an exhausted row is never retried. */
  async claimDue(
    now: Date,
    staleBefore: Date,
    maxAttempts: number,
  ): Promise<AlertEvidenceDocument | null> {
    return (await this.open()).findOneAndUpdate(
      {
        attempts: { $lt: maxAttempts },
        $or: [
          { state: 'pending', dueAt: { $lte: now } },
          { state: 'collecting', claimedAt: { $lt: staleBefore } },
        ],
      },
      { $set: { state: 'collecting', claimedAt: now }, $inc: { attempts: 1 } },
      { returnDocument: 'after', sort: { dueAt: 1 } },
    );
  }

  async abandonExhausted(staleBefore: Date, maxAttempts: number): Promise<void> {
    await (
      await this.open()
    ).updateMany(
      { state: 'collecting', attempts: { $gte: maxAttempts }, claimedAt: { $lt: staleBefore } },
      { $set: { state: 'unavailable', reason: 'service-unreachable' } },
    );
  }

  async finish(id: string, claimedAt: Date, patch: Partial<AlertEvidenceDocument>): Promise<void> {
    await (
      await this.open()
    ).updateOne({ _id: id, state: 'collecting', claimedAt }, { $set: patch });
  }

  async find(id: string): Promise<AlertEvidenceDocument | null> {
    return (await this.open()).findOne({ _id: id });
  }

  private async open(): Promise<Collection<AlertEvidenceDocument>> {
    return (await getDatabase()).collection<AlertEvidenceDocument>(EVIDENCE_COLLECTION);
  }
}
