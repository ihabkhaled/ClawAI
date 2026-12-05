import { describe, expect, it } from 'vitest';
import {
  InMemoryHashChainStore,
  computeEntryHash,
  verifyChainIntegrity,
  verifyChainIntegrityFromStore,
} from '../hash-chain';
import { GENESIS_PREV_HASH, type HashChainEntry } from '../types';

describe('hash-chain: computeEntryHash', () => {
  it('is deterministic regardless of payload key order', () => {
    const recordedAt = new Date('2026-12-05T00:00:00.000Z');
    const a = computeEntryHash({
      seq: 0,
      kind: 'watchdog-event',
      recordedAt,
      payload: { a: 1, b: 2 },
      prevHash: GENESIS_PREV_HASH,
    });
    const b = computeEntryHash({
      seq: 0,
      kind: 'watchdog-event',
      recordedAt,
      payload: { b: 2, a: 1 },
      prevHash: GENESIS_PREV_HASH,
    });
    expect(a).toBe(b);
  });

  it('changes when any input field changes', () => {
    const recordedAt = new Date('2026-12-05T00:00:00.000Z');
    const base = {
      seq: 0,
      kind: 'watchdog-event' as const,
      recordedAt,
      payload: { a: 1 },
      prevHash: GENESIS_PREV_HASH,
    };
    const baseline = computeEntryHash(base);
    expect(computeEntryHash({ ...base, seq: 1 })).not.toBe(baseline);
    expect(computeEntryHash({ ...base, payload: { a: 2 } })).not.toBe(baseline);
    expect(computeEntryHash({ ...base, prevHash: '1'.repeat(64) })).not.toBe(baseline);
  });
});

describe('hash-chain: InMemoryHashChainStore + verifyChainIntegrity', () => {
  it('reports an empty chain as valid', async () => {
    const store = new InMemoryHashChainStore();
    const result = await verifyChainIntegrityFromStore(store);
    expect(result).toEqual({ valid: true, entryCount: 0 });
  });

  it('reports a chain of legitimately-appended entries as valid', async () => {
    const store = new InMemoryHashChainStore();
    await store.appendEntry('watchdog-event', { summary: 'first' });
    await store.appendEntry('watchdog-action', { actionType: 'rate-limit-source-ip' });
    await store.appendEntry('watchdog-event', { summary: 'third' });

    const result = await verifyChainIntegrityFromStore(store);
    expect(result.valid).toBe(true);
    expect(result.entryCount).toBe(3);
  });

  it("links each entry to the previous entry's hash", async () => {
    const store = new InMemoryHashChainStore();
    const first = await store.appendEntry('watchdog-event', { summary: 'first' });
    const second = await store.appendEntry('watchdog-event', { summary: 'second' });

    expect(first.prevHash).toBe(GENESIS_PREV_HASH);
    expect(second.prevHash).toBe(first.hash);
  });

  it('detects a tampered payload (hash no longer matches recomputed hash)', async () => {
    const store = new InMemoryHashChainStore();
    await store.appendEntry('watchdog-event', { summary: 'first' });
    await store.appendEntry('watchdog-event', { summary: 'second' });

    const entries = await store.listEntries();
    const tampered: HashChainEntry[] = entries.map((entry, index) =>
      index === 0 ? { ...entry, payload: { summary: 'TAMPERED' } } : entry,
    );

    const result = verifyChainIntegrity(tampered);
    expect(result.valid).toBe(false);
    expect(result.brokenAtIndex).toBe(0);
    expect(result.reason).toMatch(/tampered/i);
  });

  it('detects a broken link (prevHash no longer matches) when an entry is swapped for an unrelated one', async () => {
    const storeA = new InMemoryHashChainStore();
    await storeA.appendEntry('watchdog-event', { summary: 'first' });
    await storeA.appendEntry('watchdog-event', { summary: 'second' });
    const entriesA = await storeA.listEntries();

    const storeB = new InMemoryHashChainStore();
    await storeB.appendEntry('watchdog-event', { summary: 'unrelated-genesis' });
    const [unrelatedFirst] = await storeB.listEntries();

    const spliced: HashChainEntry[] = [
      unrelatedFirst as HashChainEntry,
      entriesA[1] as HashChainEntry,
    ];
    const result = verifyChainIntegrity(spliced);
    expect(result.valid).toBe(false);
    expect(result.brokenAtIndex).toBe(1);
    expect(result.reason).toMatch(/prevhash/i);
  });

  it('detects a gap (an entry removed from the middle of the chain)', async () => {
    const store = new InMemoryHashChainStore();
    await store.appendEntry('watchdog-event', { summary: 'first' });
    await store.appendEntry('watchdog-event', { summary: 'second' });
    await store.appendEntry('watchdog-event', { summary: 'third' });

    const entries = await store.listEntries();
    const withGap = [entries[0] as HashChainEntry, entries[2] as HashChainEntry];

    const result = verifyChainIntegrity(withGap);
    expect(result.valid).toBe(false);
    expect(result.brokenAtIndex).toBe(1);
  });
});
