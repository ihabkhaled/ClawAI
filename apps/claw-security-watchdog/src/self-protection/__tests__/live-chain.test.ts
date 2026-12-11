import { beforeEach, describe, expect, it, vi } from 'vitest';

import { InMemoryChainLedger } from '../chain-ledger';
import { toChainPayload } from '../chain-logging';
import { ChainVerifier, pruneChain } from '../chain-verifier';
import { CHAIN_WRITE_FAILURE_LIMIT, ChainWriter } from '../chain-writer';
import { createSelfProtectionRuntime, HEALTH_MAX_AGE_MS } from '../runtime';
import { loadSelfProtectionConfig } from '../config';
import { WatcherHeartbeatRegistry } from '../watcher-heartbeats';
import type { HashChainEntry, WatchdogEvent } from '../types';

const payloads = (count: number, from = 0): Record<string, unknown>[] =>
  Array.from({ length: count }, (_, index) => ({ eventId: `e-${from + index}` }));

let ledger: InMemoryChainLedger;
let writer: ChainWriter;

beforeEach(() => {
  ledger = new InMemoryChainLedger();
  writer = new ChainWriter(ledger);
});

async function verify(): Promise<ReturnType<ChainVerifier['step']>> {
  return new ChainVerifier(ledger).step();
}

function entry(seq: number): HashChainEntry {
  const found = ledger.stored.get(seq);
  if (found === undefined) throw new Error(`no entry ${seq}`);
  return found;
}

describe('writing the chain', () => {
  it('appends a batch that verifies, and continues it after a restart', async () => {
    await writer.append('watchdog-event', payloads(3));
    await new ChainWriter(ledger).append('watchdog-event', payloads(2, 3));

    expect(await verify()).toEqual({ valid: true, entryCount: 5 });
    expect(ledger.marks.headSeq).toBe(4);
  });

  it('keeps batches in order when they are appended at the same time', async () => {
    await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        writer.append('watchdog-event', payloads(3, index * 3)),
      ),
    );

    expect(await verify()).toEqual({ valid: true, entryCount: 30 });
  });

  it('never forks when two writers race for the same position', async () => {
    const other = new ChainWriter(ledger);
    await Promise.all([
      writer.append('watchdog-event', payloads(20)),
      other.append('watchdog-event', payloads(20, 100)),
    ]);

    expect(await verify()).toEqual({ valid: true, entryCount: 40 });
    const ids = [...ledger.stored.values()].map((stored) => stored.payload['eventId']);
    expect(new Set(ids).size).toBe(40);
  });

  it('is reported unhealthy after several failed batches and recovers on the next good one', async () => {
    const insert = vi.spyOn(ledger, 'insert').mockRejectedValue(new Error('mongo down'));
    for (let index = 0; index < CHAIN_WRITE_FAILURE_LIMIT; index += 1) {
      await expect(writer.append('watchdog-event', payloads(1))).rejects.toThrow('mongo down');
    }
    expect(writer.isHealthy()).toBe(false);

    insert.mockRestore();
    await writer.append('watchdog-event', payloads(1));
    expect(writer.isHealthy()).toBe(true);
  });
});

describe('verifying the chain', () => {
  beforeEach(async () => {
    await writer.append('watchdog-event', payloads(10));
  });

  it('finds an edited entry', async () => {
    ledger.stored.set(4, { ...entry(4), payload: { eventId: 'rewritten' } });

    expect(await verify()).toMatchObject({ valid: false, brokenAtIndex: 4 });
  });

  it('finds a removed entry', async () => {
    ledger.stored.delete(4);

    expect(await verify()).toMatchObject({ valid: false, brokenAtIndex: 4 });
  });

  it('finds entries cut off the end, which a plain walk would call valid', async () => {
    ledger.stored.delete(9);
    ledger.stored.delete(8);

    expect(await verify()).toMatchObject({ valid: false, brokenAtIndex: 8 });
  });

  it('finds an emptied chain instead of calling it valid', async () => {
    ledger.stored.clear();

    const result = await verify();
    expect(result.valid).toBe(false);
    expect(result.reason).toContain('is empty');
  });

  it('keeps the cut visible after new events are written over it', async () => {
    ledger.stored.clear();

    await new ChainWriter(ledger).append('watchdog-event', payloads(50, 10));

    expect(await verify()).toMatchObject({ valid: false, brokenAtIndex: 0 });
  });

  it('reads a bounded slice per step and still reaches a late edit', async () => {
    const verifier = new ChainVerifier(ledger, { pageSize: 2, pagesPerStep: 2 });
    const reads = vi.spyOn(ledger, 'readRange');
    ledger.stored.set(9, { ...entry(9), payload: { eventId: 'rewritten' } });

    expect((await verifier.step()).valid).toBe(true);
    expect(reads).toHaveBeenCalledTimes(2);
    expect((await verifier.step()).valid).toBe(true);
    expect(await verifier.step()).toMatchObject({ valid: false, brokenAtIndex: 9 });
  });

  it('keeps reporting a break while the next pass has not reached it again', async () => {
    const verifier = new ChainVerifier(ledger, { pageSize: 2, pagesPerStep: 2 });
    const good = entry(9);
    ledger.stored.set(9, { ...good, payload: { eventId: 'rewritten' } });
    await verifier.step();
    await verifier.step();
    expect((await verifier.step()).valid).toBe(false);
    expect((await verifier.step()).valid).toBe(false);

    ledger.stored.set(9, good);
    await verifier.step();
    expect((await verifier.step()).valid).toBe(true);
  });

  it('stays valid after the oldest entries are pruned', async () => {
    expect(await pruneChain(ledger, 4, 0)).toBe(true);

    expect(ledger.stored.size).toBe(4);
    expect(await verify()).toEqual({ valid: true, entryCount: 4 });
  });

  it('finds old entries removed by hand, past the point pruning reached', async () => {
    await pruneChain(ledger, 6, 0);
    ledger.stored.delete(4);

    expect(await verify()).toMatchObject({ valid: false, brokenAtIndex: 4 });
  });

  it('does not prune a chain inside its limit', async () => {
    expect(await pruneChain(ledger, 8, 5)).toBe(false);
    expect(ledger.stored.size).toBe(10);
  });
});

function event(overrides: Partial<WatchdogEvent> = {}): WatchdogEvent {
  return {
    id: 'evt-1',
    domain: 'log',
    severity: 'suspicious',
    source: '203.0.113.7',
    detectedAt: '2026-12-11T00:00:00.000Z',
    summary: 'probe',
    rawEvidence: { kind: 'attack-signature' },
    ...overrides,
  };
}

describe('what is chained for an event', () => {
  it('holds identifiers and a digest, never the content', () => {
    const payload = toChainPayload(event({ summary: 'password=hunter2' }));

    expect(Object.keys(payload).sort()).toEqual([
      'detectedAt',
      'digest',
      'domain',
      'eventId',
      'severity',
    ]);
    expect(JSON.stringify(payload)).not.toContain('hunter2');
  });

  it('gives a different digest when the content differs', () => {
    expect(toChainPayload(event())['digest']).not.toBe(
      toChainPayload(event({ summary: 'other' }))['digest'],
    );
  });

  it('is unchanged by a storage round trip, whatever an attacker typed', async () => {
    const hostile = event({
      id: 'bad-\uD800-id',
      detectedAt: 'not a date',
      rawEvidence: { path: '\uDFFF', missing: undefined, count: Number.NaN },
    });
    const payload = toChainPayload(hostile);
    const roundTripped = Buffer.from(JSON.stringify(payload), 'utf8').toString('utf8');

    expect(JSON.parse(roundTripped)).toEqual(payload);
    await writer.append('watchdog-event', [payload]);
    expect((await verify()).valid).toBe(true);
  });

  it('still chains an event whose content cannot be written as JSON', () => {
    const circular: Record<string, unknown> = {};
    circular['self'] = circular;

    expect(toChainPayload(event({ rawEvidence: circular }))['digest']).toBe('unavailable');
  });
});

describe('the self-protection runtime', () => {
  const config = { ...loadSelfProtectionConfig(), expectedWatchers: ['log'] };

  function setup(): {
    runtime: ReturnType<typeof createSelfProtectionRuntime>;
    emit: ReturnType<typeof vi.fn>;
    advance: () => void;
  } {
    const registry = new WatcherHeartbeatRegistry({ maxSilenceMs: 60_000 });
    registry.recordHeartbeat('log');
    const emit = vi.fn();
    let clock = 0;
    const runtime = createSelfProtectionRuntime({
      config,
      ledger,
      registry,
      emit,
      now: () => clock,
    });
    return {
      runtime,
      emit,
      advance: () => {
        clock += HEALTH_MAX_AGE_MS + 1;
      },
    };
  }

  it('answers many requests with one check', async () => {
    const { runtime } = setup();
    const reads = vi.spyOn(ledger, 'readMarks');

    await Promise.all(Array.from({ length: 50 }, () => runtime.readHealth()));
    await runtime.readHealth();

    // One verification and one prune look.
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it('turns unhealthy and raises one alert when the chain is tampered with, and never prunes it', async () => {
    const { runtime, emit, advance } = setup();
    await runtime.writer.append('watchdog-event', payloads(3));
    expect((await runtime.readHealth()).healthy).toBe(true);

    ledger.stored.set(1, { ...entry(1), payload: { eventId: 'rewritten' } });
    const prune = vi.spyOn(ledger, 'pruneBefore');
    advance();
    expect((await runtime.readHealth()).healthy).toBe(false);
    advance();
    await runtime.readHealth();

    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0]?.[0]).toMatchObject({
      source: 'watchdog-self-protection',
      rawEvidence: { kind: 'log-chain-broken' },
    });
    expect(prune).not.toHaveBeenCalled();
  });

  it('is unhealthy while new events cannot be added to the chain', async () => {
    const { runtime } = setup();
    vi.spyOn(ledger, 'insert').mockRejectedValue(new Error('read only'));
    for (let index = 0; index < CHAIN_WRITE_FAILURE_LIMIT; index += 1) {
      await runtime.writer.append('watchdog-event', payloads(1)).catch(() => null);
    }

    const health = await runtime.readHealth();

    expect(health.healthy).toBe(false);
    expect(health.reason).toContain('not being added');
  });
});
