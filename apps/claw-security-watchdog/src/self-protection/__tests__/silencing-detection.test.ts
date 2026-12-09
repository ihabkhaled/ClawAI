import { describe, expect, it } from 'vitest';
import { runSilencingCheck, SilencingStateTracker } from '../silencing-detection';
import type { ChainIntegrityResult, WatchdogEvent } from '../types';

const healthyChain: ChainIntegrityResult = { valid: true, entryCount: 3 };
const brokenChain: ChainIntegrityResult = {
  valid: false,
  brokenAtIndex: 1,
  reason: 'tampered',
  entryCount: 3,
};

describe('runSilencingCheck', () => {
  it('emits nothing when the chain is intact and no watcher is silenced', () => {
    const emitted: WatchdogEvent[] = [];
    const result = runSilencingCheck({
      chainIntegrity: healthyChain,
      silencedWatchers: [],
      emit: (event) => emitted.push(event),
    });
    expect(result).toEqual([]);
    expect(emitted).toEqual([]);
  });

  it('emits a confirmed-threat network-domain event when the chain is broken', () => {
    const emitted: WatchdogEvent[] = [];
    const result = runSilencingCheck({
      chainIntegrity: brokenChain,
      silencedWatchers: [],
      emit: (event) => emitted.push(event),
    });

    expect(result).toHaveLength(1);
    expect(emitted).toHaveLength(1);
    expect(result[0]).toMatchObject({ domain: 'network', severity: 'confirmed-threat' });
    expect(result[0]?.summary).toMatch(/log chain is broken/i);
    expect(result[0]?.summary).toMatch(/tampered/i);
    expect(result[0]?.rawEvidence['kind']).toBe('log-chain-broken');
  });

  it('emits a confirmed-threat network-domain event when a watcher is silenced', () => {
    const emitted: WatchdogEvent[] = [];
    const result = runSilencingCheck({
      chainIntegrity: healthyChain,
      silencedWatchers: ['network'],
      emit: (event) => emitted.push(event),
    });

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ domain: 'network', severity: 'confirmed-threat' });
    expect(result[0]?.summary).toMatch(/network/);
  });

  it('emits two independent events when both the chain is broken and a watcher is silenced', () => {
    const emitted: WatchdogEvent[] = [];
    const result = runSilencingCheck({
      chainIntegrity: brokenChain,
      silencedWatchers: ['log'],
      emit: (event) => emitted.push(event),
    });

    expect(result).toHaveLength(2);
    expect(emitted).toHaveLength(2);
  });

  it('uses the provided clock for detectedAt', () => {
    const now = new Date('2026-12-05T12:00:00.000Z');
    const result = runSilencingCheck({
      chainIntegrity: brokenChain,
      silencedWatchers: [],
      now: () => now,
      emit: () => {
        /* no-op */
      },
    });
    expect(result[0]?.detectedAt).toBe(now.toISOString());
  });
});

describe('runSilencingCheck with a tracker', () => {
  const intact = healthyChain;
  it('emits once per silencing, not once per check, and again after a recovery', () => {
    const emitted: unknown[] = [];
    const tracker = new SilencingStateTracker();
    const run = (silenced: string[]) =>
      runSilencingCheck({
        chainIntegrity: intact,
        silencedWatchers: silenced,
        tracker,
        emit: (e) => emitted.push(e),
      });
    run(['log']);
    run(['log']);
    expect(emitted).toHaveLength(1);
    run(['log', 'mcp']);
    expect(emitted).toHaveLength(2);
    run([]);
    run(['log']);
    expect(emitted).toHaveLength(3);
  });
});
