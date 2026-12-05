/**
 * Tamper-evident hash chain for `WatchdogEvent`s and `watchdog_actions`
 * entries, stored in the `watchdog_log_chain` Mongo collection.
 *
 * This is the same-server-only substitute for a second-server
 * file-integrity cross-check (see `types.ts` for why). Each entry's hash
 * covers the previous entry's hash, so deleting, reordering or editing any
 * past entry breaks every hash computed from that point forward —
 * `verifyChainIntegrity` walks the whole chain and recomputes every hash to
 * detect exactly that.
 */

import { createHash } from 'node:crypto';
import type { Collection } from 'mongodb';
import {
  GENESIS_PREV_HASH,
  type ChainIntegrityResult,
  type HashChainEntry,
  type HashChainEntryKind,
} from './types';

/**
 * Deterministic JSON stringify: object keys are sorted recursively so the
 * same logical payload always hashes the same way regardless of how it was
 * constructed (insertion order of object literals, Mongo round-tripping,
 * ...). Arrays keep their order — order is meaningful there.
 */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortForStableStringify(value));
}

function sortForStableStringify(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortForStableStringify);
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value !== null && typeof value === 'object') {
    const sortedKeys = Object.keys(value as Record<string, unknown>).sort();
    // `Object.create(null)` rather than `{}`: a payload field literally named `__proto__` is
    // realistic here (this canonicalizes arbitrary event/action payloads, not a closed shape),
    // and assigning `result['__proto__'] = ...` on a normal object literal invokes the inherited
    // accessor instead of creating an own property — silently dropping that field from the
    // canonical form and from the hash this chain's tamper-evidence depends on. A null-prototype
    // object has no such accessor, so every key, `__proto__` included, becomes a real own
    // property that `JSON.stringify` (and a later re-read of `result[key]`) sees.
    const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const key of sortedKeys) {
      // `key` only ever comes from `Object.keys` of this same `value`, i.e. its own enumerable
      // property names — never an attacker-chosen arbitrary string independent of what `value`
      // actually contains.
      // eslint-disable-next-line security/detect-object-injection
      result[key] = sortForStableStringify((value as Record<string, unknown>)[key]);
    }
    return result;
  }
  return value;
}

/** Computes the hash for one chain entry, given everything except `hash` itself. */
export function computeEntryHash(input: {
  seq: number;
  kind: HashChainEntryKind;
  recordedAt: Date;
  payload: Record<string, unknown>;
  prevHash: string;
}): string {
  const canonical = stableStringify({
    seq: input.seq,
    kind: input.kind,
    recordedAt: input.recordedAt.toISOString(),
    payload: input.payload,
    prevHash: input.prevHash,
  });
  return createHash('sha256').update(canonical).digest('hex');
}

/** Builds the next chain entry given the current last entry (or `undefined` for an empty chain). */
export function buildNextChainEntry(
  previous: HashChainEntry | undefined,
  kind: HashChainEntryKind,
  payload: Record<string, unknown>,
  recordedAt: Date = new Date(),
): HashChainEntry {
  const seq = previous ? previous.seq + 1 : 0;
  const prevHash = previous ? previous.hash : GENESIS_PREV_HASH;
  const hash = computeEntryHash({ seq, kind, recordedAt, payload, prevHash });
  return { seq, kind, recordedAt, payload, prevHash, hash };
}

/**
 * Walks a chain, in `seq` order, and recomputes every hash. Pure function —
 * no I/O — so it can be unit-tested directly against an in-memory array and
 * reused by both the in-memory and the Mongo-backed store.
 */
export function verifyChainIntegrity(entries: readonly HashChainEntry[]): ChainIntegrityResult {
  let expectedPrevHash = GENESIS_PREV_HASH;

  for (let i = 0; i < entries.length; i += 1) {
    // `i` is this loop's own bounded counter (0..entries.length), never a request-derived key.
    // eslint-disable-next-line security/detect-object-injection
    const entry = entries[i];
    if (!entry) {
      return {
        valid: false,
        brokenAtIndex: i,
        reason: 'Missing entry.',
        entryCount: entries.length,
      };
    }

    if (entry.seq !== i) {
      return {
        valid: false,
        brokenAtIndex: i,
        reason: `Expected seq ${i} but found seq ${entry.seq} (gap or reordering).`,
        entryCount: entries.length,
      };
    }

    if (entry.prevHash !== expectedPrevHash) {
      return {
        valid: false,
        brokenAtIndex: i,
        reason: `prevHash mismatch at seq ${i} (chain link broken).`,
        entryCount: entries.length,
      };
    }

    const recomputed = computeEntryHash({
      seq: entry.seq,
      kind: entry.kind,
      recordedAt: entry.recordedAt,
      payload: entry.payload,
      prevHash: entry.prevHash,
    });
    if (recomputed !== entry.hash) {
      return {
        valid: false,
        brokenAtIndex: i,
        reason: `Stored hash does not match recomputed hash at seq ${i} (entry was tampered with).`,
        entryCount: entries.length,
      };
    }

    expectedPrevHash = entry.hash;
  }

  return { valid: true, entryCount: entries.length };
}

/** Storage boundary for the hash chain. Unit tests use {@link InMemoryHashChainStore}. */
export interface HashChainStore {
  appendEntry(
    kind: HashChainEntryKind,
    payload: Record<string, unknown>,
    recordedAt?: Date,
  ): Promise<HashChainEntry>;
  /** All entries, ordered by `seq` ascending. */
  listEntries(): Promise<HashChainEntry[]>;
  countEntries(): Promise<number>;
}

/** Simplest possible store: an in-process array. Used by tests and as a safe default. */
export class InMemoryHashChainStore implements HashChainStore {
  private readonly entries: HashChainEntry[] = [];

  async appendEntry(
    kind: HashChainEntryKind,
    payload: Record<string, unknown>,
    recordedAt: Date = new Date(),
  ): Promise<HashChainEntry> {
    const previous = this.entries[this.entries.length - 1];
    const entry = buildNextChainEntry(previous, kind, payload, recordedAt);
    this.entries.push(entry);
    return entry;
  }

  async listEntries(): Promise<HashChainEntry[]> {
    return [...this.entries];
  }

  async countEntries(): Promise<number> {
    return this.entries.length;
  }
}

/**
 * Mongo-backed store against the `watchdog_log_chain` collection. Takes a
 * `mongodb` driver `Collection` directly (this service's chosen driver per
 * `package.json`) rather than owning connection setup — wiring the real
 * `Db`/`Collection` instance is scaffold work outside this folder.
 *
 * Append is read-then-write (`findOne` the current tail, then `insertOne`),
 * which is correct for a single-writer service; if this service ever runs
 * with concurrent writers appending to the chain, the caller must serialize
 * calls to `appendEntry` (e.g. a mutex) to avoid two entries racing for the
 * same `seq`.
 */
export const WATCHDOG_LOG_CHAIN_COLLECTION = 'watchdog_log_chain';

export class MongoHashChainStore implements HashChainStore {
  constructor(private readonly collection: Collection<HashChainEntry>) {}

  async appendEntry(
    kind: HashChainEntryKind,
    payload: Record<string, unknown>,
    recordedAt: Date = new Date(),
  ): Promise<HashChainEntry> {
    const previous = await this.collection.findOne({}, { sort: { seq: -1 } });
    const entry = buildNextChainEntry(previous ?? undefined, kind, payload, recordedAt);
    await this.collection.insertOne(entry);
    return entry;
  }

  async listEntries(): Promise<HashChainEntry[]> {
    return this.collection.find({}, { sort: { seq: 1 } }).toArray();
  }

  async countEntries(): Promise<number> {
    return this.collection.countDocuments({});
  }
}

/** Convenience: verifies a store's current chain without the caller fetching entries itself. */
export async function verifyChainIntegrityFromStore(
  store: HashChainStore,
): Promise<ChainIntegrityResult> {
  const entries = await store.listEntries();
  return verifyChainIntegrity(entries);
}
