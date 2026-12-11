/**
 * Checks the live hash chain a bounded slice at a time. One step reads at most
 * `pageSize * pagesPerStep` entries and remembers where it stopped; after the last entry the next
 * step starts again from the beginning, so an edit to an old entry is found within one pass.
 * A found break stays reported until a whole pass runs clean.
 */

import type { ChainLedger } from './chain-ledger';
import { computeEntryHash } from './hash-chain';
import type { ChainIntegrityResult, HashChainEntry } from './types';

export const CHAIN_VERIFY_PAGE_SIZE = 500;
export const CHAIN_VERIFY_PAGES_PER_STEP = 10;
/** Entries kept. Older ones are pruned, so the collection stays small enough to walk. */
export const CHAIN_MAX_ENTRIES = 200_000;
/** Pruning waits for this many extra entries, so it is not done on every step. */
export const CHAIN_PRUNE_SLACK = 5_000;

export interface ChainVerifierOptions {
  pageSize?: number;
  pagesPerStep?: number;
}

interface Cursor {
  nextSeq: number;
  prevHash: string;
}

interface Break {
  seq: number;
  reason: string;
}

function inspect(entry: HashChainEntry, cursor: Cursor): Break | null {
  const seq = cursor.nextSeq;
  if (entry.seq !== seq) {
    return {
      seq,
      reason: `Expected seq ${seq} but found seq ${entry.seq} (entries were removed).`,
    };
  }
  if (entry.prevHash !== cursor.prevHash) {
    return { seq, reason: `prevHash mismatch at seq ${seq} (chain link broken).` };
  }
  const recorded = entry.recordedAt;
  if (!(recorded instanceof Date) || Number.isNaN(recorded.getTime())) {
    return { seq, reason: `Entry ${seq} has no readable time (entry was tampered with).` };
  }
  if (computeEntryHash(entry) !== entry.hash) {
    return {
      seq,
      reason: `Stored hash does not match recomputed hash at seq ${seq} (entry was tampered with).`,
    };
  }
  return null;
}

export class ChainVerifier {
  private cursor: Cursor | null = null;
  private failure: Break | null = null;
  private highestSeen = -1;
  private readonly pageSize: number;
  private readonly pagesPerStep: number;

  constructor(
    private readonly ledger: ChainLedger,
    options: ChainVerifierOptions = {},
  ) {
    this.pageSize = options.pageSize ?? CHAIN_VERIFY_PAGE_SIZE;
    this.pagesPerStep = options.pagesPerStep ?? CHAIN_VERIFY_PAGES_PER_STEP;
  }

  /** Verifies the next slice. Not safe to call twice at once. */
  async step(): Promise<ChainIntegrityResult> {
    // Marks first: they only ever lag the tail, unless entries were removed.
    const marks = await this.ledger.readMarks();
    const tail = await this.ledger.readTail();
    const tailSeq = tail?.seq ?? -1;
    const written = Math.max(marks.headSeq, this.highestSeen);
    const entryCount = tail === null ? 0 : Math.max(0, tail.seq - marks.startSeq + 1);
    if (tailSeq < written) {
      const end = tail === null ? 'is empty' : `ends at seq ${tail.seq}`;
      return {
        valid: false,
        brokenAtIndex: tailSeq + 1,
        reason: `Entries were removed from the end: seq ${written} was written, the chain ${end}.`,
        entryCount,
      };
    }
    this.highestSeen = tailSeq;
    if (tail !== null) {
      await this.walk(marks.startSeq, marks.startPrevHash, tail.seq);
    }
    if (this.failure === null) return { valid: true, entryCount };
    return {
      valid: false,
      brokenAtIndex: this.failure.seq,
      reason: this.failure.reason,
      entryCount,
    };
  }

  private async walk(startSeq: number, startPrevHash: string, tailSeq: number): Promise<void> {
    let cursor =
      this.cursor === null || this.cursor.nextSeq < startSeq
        ? { nextSeq: startSeq, prevHash: startPrevHash }
        : this.cursor;
    for (let page = 0; page < this.pagesPerStep; page += 1) {
      const entries = await this.ledger.readRange(cursor.nextSeq, tailSeq, this.pageSize);
      for (const entry of entries) {
        const found = inspect(entry, cursor);
        if (found !== null) {
          this.failure = found;
          this.cursor = null;
          return;
        }
        cursor = { nextSeq: entry.seq + 1, prevHash: entry.hash };
      }
      if (cursor.nextSeq > tailSeq) {
        this.failure = null;
        this.cursor = null;
        return;
      }
      if (entries.length === 0) {
        this.failure = { seq: cursor.nextSeq, reason: `Entry ${cursor.nextSeq} is missing.` };
        this.cursor = null;
        return;
      }
    }
    this.cursor = cursor;
  }
}

/** Drops the oldest entries once the chain is well past its size limit. */
export async function pruneChain(
  ledger: ChainLedger,
  maxEntries: number = CHAIN_MAX_ENTRIES,
  slack: number = CHAIN_PRUNE_SLACK,
): Promise<boolean> {
  const marks = await ledger.readMarks();
  const tail = await ledger.readTail();
  if (tail === null || tail.seq - marks.startSeq + 1 <= maxEntries + slack) return false;
  const first = await ledger.readEntry(tail.seq - maxEntries + 1);
  if (first === null) return false;
  await ledger.pruneBefore(first);
  return true;
}
