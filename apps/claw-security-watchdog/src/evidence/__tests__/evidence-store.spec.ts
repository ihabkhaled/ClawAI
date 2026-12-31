import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createEvidenceRequester } from '../evidence-request';
import { MongoEvidenceStore } from '../evidence-store';
import type { AlertEvidenceDocument } from '../evidence.types';
import { LIMITS, NOW } from './support';

const fake = {
  aggregate: vi.fn(),
  updateOne: vi.fn(),
  replaceOne: vi.fn(),
  findOneAndUpdate: vi.fn(),
  findOne: vi.fn(),
};

vi.mock('../../shared/mongo-client', () => ({
  getDatabase: vi.fn(async () => ({ collection: () => fake })),
}));

const SINCE = new Date(NOW.getTime() - 3_600_000);
const counted = (rows: Array<{ total: number }>) => ({ toArray: async () => rows });
const document = { _id: 'alert-1', take: 2, takenAt: [NOW] } as AlertEvidenceDocument;

describe('MongoEvidenceStore', () => {
  const store = new MongoEvidenceStore();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('counts takes, and a row without take times once unless it was skipped', async () => {
    fake.aggregate.mockReturnValue(counted([{ total: 3 }]));
    expect(await store.countSince(SINCE)).toBe(3);
    expect(fake.aggregate).toHaveBeenCalledWith([
      { $unwind: { path: '$takenAt', preserveNullAndEmptyArrays: true } },
      {
        $match: {
          $or: [
            { takenAt: { $gte: SINCE } },
            { takenAt: { $exists: false }, createdAt: { $gte: SINCE }, state: { $ne: 'skipped' } },
          ],
        },
      },
      { $count: 'total' },
    ]);
  });

  it('counts zero when nothing matches', async () => {
    fake.aggregate.mockReturnValue(counted([]));
    expect(await store.countSince(SINCE)).toBe(0);
  });

  it('replaces the whole row by alert id and writes one when none exists', async () => {
    await store.replace(document);
    expect(fake.replaceOne).toHaveBeenCalledWith(
      { _id: 'alert-1' },
      { take: 2, takenAt: [NOW] },
      { upsert: true },
    );
  });

  it('writes nothing when a refused reopen finds collected evidence', async () => {
    fake.findOne.mockResolvedValue({ ...document, state: 'collected' });
    fake.aggregate.mockReturnValue(counted([{ total: LIMITS.maxPerHour }]));
    const request = createEvidenceRequester(
      store,
      async () => LIMITS,
      () => NOW,
    );
    await request(
      { _id: 'alert-1', severity: 'high', category: 'threat' } as never,
      { detectedAt: NOW.toISOString(), source: 'x', domain: 'x', rawEvidence: {} } as never,
      { created: false, reopened: true },
    );
    expect(fake.replaceOne).not.toHaveBeenCalled();
    expect(fake.updateOne).not.toHaveBeenCalled();
  });

  it('finishes only the claim that is still collecting', async () => {
    await store.finish('alert-1', NOW, { state: 'collected' });
    expect(fake.updateOne).toHaveBeenCalledWith(
      { _id: 'alert-1', state: 'collecting', claimedAt: NOW },
      { $set: { state: 'collected' } },
    );
  });

  it('claims the oldest due or stale row that still has attempts left', async () => {
    fake.findOneAndUpdate.mockResolvedValue(null);
    expect(await store.claimDue(NOW, SINCE, 3)).toBeNull();
    expect(fake.findOneAndUpdate).toHaveBeenCalledWith(
      {
        attempts: { $lt: 3 },
        $or: [
          { state: 'pending', dueAt: { $lte: NOW } },
          { state: 'collecting', claimedAt: { $lt: SINCE } },
        ],
      },
      { $set: { state: 'collecting', claimedAt: NOW }, $inc: { attempts: 1 } },
      { returnDocument: 'after', sort: { dueAt: 1 } },
    );
  });
});
