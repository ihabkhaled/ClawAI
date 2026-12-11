import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MongoChainLedger } from '../chain-ledger';
import { buildNextChainEntry } from '../hash-chain';

const entries = vi.hoisted(() => ({
  createIndex: vi.fn(),
  findOne: vi.fn(),
  find: vi.fn(),
  insertMany: vi.fn(),
  deleteMany: vi.fn(),
}));
const marks = vi.hoisted(() => ({ findOne: vi.fn(), updateOne: vi.fn() }));

vi.mock('../../shared/mongo-client', () => ({
  getWatchdogLogChainCollection: vi.fn(async () => entries),
  getDatabase: vi.fn(async () => ({ collection: () => marks })),
}));

const first = buildNextChainEntry(undefined, 'watchdog-event', { eventId: 'a' });
const second = buildNextChainEntry(first, 'watchdog-event', { eventId: 'b' });

beforeEach(() => {
  vi.resetAllMocks();
});

describe('MongoChainLedger', () => {
  it('builds the unique index once, and tries again after a failure', async () => {
    const ledger = new MongoChainLedger();
    entries.createIndex.mockRejectedValueOnce(new Error('down'));

    await expect(ledger.ensureReady()).rejects.toThrow('down');
    await ledger.ensureReady();
    await ledger.ensureReady();

    expect(entries.createIndex).toHaveBeenCalledTimes(2);
    expect(entries.createIndex).toHaveBeenCalledWith({ seq: 1 }, { unique: true });
  });

  it('reads a bounded, ordered range', async () => {
    entries.find.mockReturnValue({ toArray: async () => [first] });

    await new MongoChainLedger().readRange(5, 90, 500);

    expect(entries.find).toHaveBeenCalledWith(
      { seq: { $gte: 5, $lte: 90 } },
      { sort: { seq: 1 }, limit: 500 },
    );
  });

  it('reports how many were written before another writer took a position', async () => {
    entries.insertMany.mockRejectedValue({ code: 11_000, result: { insertedCount: 1 } });

    expect(await new MongoChainLedger().insert([first, second])).toBe(1);
  });

  it('throws any other write error', async () => {
    entries.insertMany.mockRejectedValue(new Error('disk full'));

    await expect(new MongoChainLedger().insert([first])).rejects.toThrow('disk full');
  });

  it('reads a missing marks document as a chain that never had an entry', async () => {
    marks.findOne.mockResolvedValue(null);

    expect(await new MongoChainLedger().readMarks()).toMatchObject({ startSeq: 0, headSeq: -1 });
  });

  it('only ever moves the head mark forward', async () => {
    await new MongoChainLedger().raiseHead(second);

    expect(marks.updateOne).toHaveBeenLastCalledWith(
      { _id: 'chain-marks', headSeq: { $lt: 1 } },
      { $set: { headSeq: 1, headHash: second.hash } },
    );
  });

  it('saves the new start before deleting what is older', async () => {
    const order: string[] = [];
    marks.updateOne.mockImplementation(async () => {
      order.push('marks');
    });
    entries.deleteMany.mockImplementation(async () => {
      order.push('delete');
    });

    await new MongoChainLedger().pruneBefore(second);

    expect(order).toEqual(['marks', 'marks', 'delete']);
    expect(entries.deleteMany).toHaveBeenCalledWith({ seq: { $lt: 1 } });
  });
});
