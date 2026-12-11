/**
 * Where the live hash chain is stored: the entries (`watchdog_log_chain`) and one marks document
 * (`watchdog_log_chain_marks`). The marks say where the chain starts after pruning and how far it
 * was ever written, so a chain that was cut or emptied does not read as a short, valid one.
 *
 * Every read here is bounded and served by the unique index on `seq`. That index is also what
 * keeps two writers (two containers during a deploy) from both writing the same position.
 */

import type { Collection } from 'mongodb';

import { getDatabase, getWatchdogLogChainCollection } from '../shared/mongo-client';
import { GENESIS_PREV_HASH, type HashChainEntry } from './types';

export const WATCHDOG_LOG_CHAIN_MARKS_COLLECTION = 'watchdog_log_chain_marks';
const MARKS_ID = 'chain-marks';
const DUPLICATE_KEY_CODE = 11_000;

export interface ChainMarks {
  /** `seq` of the oldest entry that must still exist. */
  startSeq: number;
  /** The `prevHash` that entry must carry (the hash of the last pruned one). */
  startPrevHash: string;
  /** Highest `seq` ever written, -1 for a chain that never had an entry. */
  headSeq: number;
  headHash: string;
}

export const EMPTY_CHAIN_MARKS: Readonly<ChainMarks> = {
  startSeq: 0,
  startPrevHash: GENESIS_PREV_HASH,
  headSeq: -1,
  headHash: GENESIS_PREV_HASH,
};

export interface ChainLedger {
  /** Creates the unique index. Safe to call again. */
  ensureReady(): Promise<void>;
  readMarks(): Promise<ChainMarks>;
  readTail(): Promise<HashChainEntry | null>;
  readEntry(seq: number): Promise<HashChainEntry | null>;
  /** Entries with `fromSeq <= seq <= toSeq`, ascending, at most `limit`. */
  readRange(fromSeq: number, toSeq: number, limit: number): Promise<HashChainEntry[]>;
  /** Writes in order and stops at the first taken `seq`. Returns how many were written. */
  insert(entries: readonly HashChainEntry[]): Promise<number>;
  /** Moves the "written up to here" mark forward; never backwards. */
  raiseHead(entry: HashChainEntry): Promise<void>;
  /** Saves the new start, then deletes everything before it. */
  pruneBefore(first: HashChainEntry): Promise<void>;
}

interface MarksDocument extends ChainMarks {
  _id: string;
}

function isDuplicateKey(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === DUPLICATE_KEY_CODE;
}

function insertedBefore(error: unknown): number {
  const result = (error as { result?: { insertedCount?: unknown } }).result;
  return typeof result?.insertedCount === 'number' ? result.insertedCount : 0;
}

export class MongoChainLedger implements ChainLedger {
  private indexed: Promise<void> | null = null;

  ensureReady(): Promise<void> {
    this.indexed ??= this.createIndex().catch((error: unknown) => {
      this.indexed = null;
      throw error;
    });
    return this.indexed;
  }

  async readMarks(): Promise<ChainMarks> {
    const stored = await (await this.marks()).findOne({ _id: MARKS_ID });
    if (stored === null) return { ...EMPTY_CHAIN_MARKS };
    const { startSeq, startPrevHash, headSeq, headHash } = stored;
    return { startSeq, startPrevHash, headSeq, headHash };
  }

  async readTail(): Promise<HashChainEntry | null> {
    return (await this.entries()).findOne({}, { sort: { seq: -1 } });
  }

  async readEntry(seq: number): Promise<HashChainEntry | null> {
    return (await this.entries()).findOne({ seq });
  }

  async readRange(fromSeq: number, toSeq: number, limit: number): Promise<HashChainEntry[]> {
    return (await this.entries())
      .find({ seq: { $gte: fromSeq, $lte: toSeq } }, { sort: { seq: 1 }, limit })
      .toArray();
  }

  async insert(entries: readonly HashChainEntry[]): Promise<number> {
    const collection = await this.entries();
    try {
      await collection.insertMany(
        entries.map((entry) => ({ ...entry })),
        { ordered: true },
      );
      return entries.length;
    } catch (error) {
      if (isDuplicateKey(error)) return insertedBefore(error);
      throw error;
    }
  }

  async raiseHead(entry: HashChainEntry): Promise<void> {
    const marks = await this.marks();
    await this.createMarks(marks);
    await marks.updateOne(
      { _id: MARKS_ID, headSeq: { $lt: entry.seq } },
      { $set: { headSeq: entry.seq, headHash: entry.hash } },
    );
  }

  async pruneBefore(first: HashChainEntry): Promise<void> {
    const marks = await this.marks();
    await this.createMarks(marks);
    await marks.updateOne(
      { _id: MARKS_ID, startSeq: { $lt: first.seq } },
      { $set: { startSeq: first.seq, startPrevHash: first.prevHash } },
    );
    await (await this.entries()).deleteMany({ seq: { $lt: first.seq } });
  }

  private async createMarks(marks: Collection<MarksDocument>): Promise<void> {
    await marks.updateOne(
      { _id: MARKS_ID },
      { $setOnInsert: { ...EMPTY_CHAIN_MARKS } },
      { upsert: true },
    );
  }

  private async createIndex(): Promise<void> {
    await (await this.entries()).createIndex({ seq: 1 }, { unique: true });
  }

  private entries(): Promise<Collection<HashChainEntry>> {
    return getWatchdogLogChainCollection<HashChainEntry>();
  }

  private async marks(): Promise<Collection<MarksDocument>> {
    return (await getDatabase()).collection<MarksDocument>(WATCHDOG_LOG_CHAIN_MARKS_COLLECTION);
  }
}

/** Same rules as the Mongo ledger, in memory. Used by tests. */
export class InMemoryChainLedger implements ChainLedger {
  readonly stored = new Map<number, HashChainEntry>();
  marks: ChainMarks = { ...EMPTY_CHAIN_MARKS };

  async ensureReady(): Promise<void> {
    // Nothing to build: the map is already unique by `seq`.
  }

  async readMarks(): Promise<ChainMarks> {
    return { ...this.marks };
  }

  async readTail(): Promise<HashChainEntry | null> {
    return this.sorted().at(-1) ?? null;
  }

  async readEntry(seq: number): Promise<HashChainEntry | null> {
    return this.stored.get(seq) ?? null;
  }

  async readRange(fromSeq: number, toSeq: number, limit: number): Promise<HashChainEntry[]> {
    return this.sorted()
      .filter((entry) => entry.seq >= fromSeq && entry.seq <= toSeq)
      .slice(0, limit);
  }

  async insert(entries: readonly HashChainEntry[]): Promise<number> {
    let written = 0;
    for (const entry of entries) {
      if (this.stored.has(entry.seq)) break;
      this.stored.set(entry.seq, { ...entry });
      written += 1;
    }
    return written;
  }

  async raiseHead(entry: HashChainEntry): Promise<void> {
    if (entry.seq <= this.marks.headSeq) return;
    this.marks = { ...this.marks, headSeq: entry.seq, headHash: entry.hash };
  }

  async pruneBefore(first: HashChainEntry): Promise<void> {
    if (first.seq > this.marks.startSeq) {
      this.marks = { ...this.marks, startSeq: first.seq, startPrevHash: first.prevHash };
    }
    for (const seq of [...this.stored.keys()]) {
      if (seq < first.seq) this.stored.delete(seq);
    }
  }

  private sorted(): HashChainEntry[] {
    return [...this.stored.values()].sort((left, right) => left.seq - right.seq);
  }
}
