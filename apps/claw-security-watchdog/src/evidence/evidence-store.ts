import type { Collection } from 'mongodb';

import { getDatabase } from '../shared/mongo-client';
import { EVIDENCE_COLLECTION } from './evidence.constants';
import type { AlertEvidenceDocument, EvidenceStorePort } from './evidence.types';

export class MongoEvidenceStore implements EvidenceStorePort {
  async insert({ _id, ...document }: AlertEvidenceDocument): Promise<void> {
    await (await this.open()).updateOne({ _id }, { $setOnInsert: document }, { upsert: true });
  }

  async countSince(since: Date): Promise<number> {
    return (await this.open()).countDocuments({
      createdAt: { $gte: since },
      state: { $ne: 'skipped' },
    });
  }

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

  async finish(id: string, patch: Partial<AlertEvidenceDocument>): Promise<void> {
    await (await this.open()).updateOne({ _id: id }, { $set: patch });
  }

  async find(id: string): Promise<AlertEvidenceDocument | null> {
    return (await this.open()).findOne({ _id: id });
  }

  private async open(): Promise<Collection<AlertEvidenceDocument>> {
    return (await getDatabase()).collection<AlertEvidenceDocument>(EVIDENCE_COLLECTION);
  }
}
