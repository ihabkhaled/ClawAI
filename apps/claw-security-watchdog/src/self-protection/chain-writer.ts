/**
 * Appends to the live hash chain. One append at a time inside this process; across processes the
 * unique `seq` index decides, and the loser re-reads the tail and continues after the winner.
 * A restart continues from what is stored. A chain whose end was removed is continued AFTER the
 * removed positions, so the gap stays visible instead of being filled over.
 */

import { logger } from '../shared/logger';
import type { ChainLedger } from './chain-ledger';
import { buildNextChainEntry } from './hash-chain';
import type { HashChainEntry, HashChainEntryKind } from './types';

/** Times one batch is retried after another writer took its position. */
const MAX_APPEND_ATTEMPTS = 5;
/** Failed batches in a row before the chain is reported as not being written. */
export const CHAIN_WRITE_FAILURE_LIMIT = 3;

export class ChainWriter {
  private queue: Promise<unknown> = Promise.resolve();
  private consecutiveFailures = 0;

  constructor(
    private readonly ledger: ChainLedger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** False once several batches in a row could not be added. */
  isHealthy(): boolean {
    return this.consecutiveFailures < CHAIN_WRITE_FAILURE_LIMIT;
  }

  /** Adds one batch, in order. Rejects when it could not be written. */
  append(kind: HashChainEntryKind, payloads: readonly Record<string, unknown>[]): Promise<void> {
    const result = this.queue.then(() => this.write(kind, payloads));
    this.queue = result.catch((error: unknown) => {
      logger.debug({ error: String(error) }, 'hash chain append failed');
    });
    return result;
  }

  private async write(
    kind: HashChainEntryKind,
    payloads: readonly Record<string, unknown>[],
  ): Promise<void> {
    try {
      await this.ledger.ensureReady();
      let rest = payloads;
      for (let attempt = 0; attempt < MAX_APPEND_ATTEMPTS && rest.length > 0; attempt += 1) {
        rest = rest.slice(await this.writeAfterTail(kind, rest));
      }
      if (rest.length > 0) {
        throw new Error(`${rest.length} hash chain entries lost every race for their position`);
      }
      this.consecutiveFailures = 0;
    } catch (error) {
      this.consecutiveFailures += 1;
      throw error;
    }
  }

  private async writeAfterTail(
    kind: HashChainEntryKind,
    payloads: readonly Record<string, unknown>[],
  ): Promise<number> {
    // Marks first: they only ever lag the tail, unless entries were removed.
    const marks = await this.ledger.readMarks();
    const tail = await this.ledger.readTail();
    let previous: HashChainEntry | undefined = tail ?? undefined;
    if (marks.headSeq > (tail?.seq ?? -1)) {
      previous = {
        seq: marks.headSeq,
        hash: marks.headHash,
        kind,
        recordedAt: this.now(),
        payload: {},
        prevHash: '',
      };
    }
    const entries: HashChainEntry[] = [];
    const recordedAt = this.now();
    for (const payload of payloads) {
      previous = buildNextChainEntry(previous, kind, payload, recordedAt);
      entries.push(previous);
    }
    const written = await this.ledger.insert(entries);
    const last = entries[written - 1];
    if (last !== undefined) {
      await this.ledger.raiseHead(last);
    }
    return written;
  }
}
