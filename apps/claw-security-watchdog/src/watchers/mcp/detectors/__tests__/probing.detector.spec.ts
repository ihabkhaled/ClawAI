import { describe, expect, it } from 'vitest';

import { detectProbing } from '../probing.detector.js';
import { createMcpWatcherState } from '../../types.js';
import { makeConnectionAttempt, makeToolInvocation } from './fixtures.js';

const config = { probingFailureThreshold: 3, probingWindowMs: 60_000 };

function at(ms: number): Date {
  return new Date(ms);
}

describe('detectProbing', () => {
  it('does not flag failures below the threshold', () => {
    const state = createMcpWatcherState();
    const events = [
      makeConnectionAttempt({ outcome: 'unreachable', occurredAt: at(0) }),
      makeConnectionAttempt({ outcome: 'unreachable', occurredAt: at(1_000) }),
    ];

    expect(detectProbing(events, state, config)).toHaveLength(0);
  });

  it('flags a burst of failures from the same server within the window as suspicious', () => {
    const state = createMcpWatcherState();
    const events = [
      makeConnectionAttempt({ serverId: 'server-7', outcome: 'rejected', occurredAt: at(0) }),
      makeConnectionAttempt({ serverId: 'server-7', outcome: 'timeout', occurredAt: at(1_000) }),
      makeConnectionAttempt({
        serverId: 'server-7',
        outcome: 'unreachable',
        occurredAt: at(2_000),
      }),
    ];

    const findings = detectProbing(events, state, config);

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      kind: 'connection-probing',
      severity: 'suspicious',
      source: 'server-7',
    });
  });

  it('escalates to confirmed-threat once failures reach double the threshold', () => {
    const state = createMcpWatcherState();
    const events = Array.from({ length: 6 }, (_, index) =>
      makeConnectionAttempt({
        serverId: 'server-7',
        outcome: 'rejected',
        occurredAt: at(index * 1_000),
      }),
    );

    const findings = detectProbing(events, state, config);

    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('confirmed-threat');
  });

  it('does not count a failure once it falls outside the sliding window', () => {
    const state = createMcpWatcherState();
    const events = [
      makeConnectionAttempt({ serverId: 'server-7', outcome: 'rejected', occurredAt: at(0) }),
      makeConnectionAttempt({ serverId: 'server-7', outcome: 'rejected', occurredAt: at(100_000) }),
      makeConnectionAttempt({ serverId: 'server-7', outcome: 'rejected', occurredAt: at(101_000) }),
    ];

    expect(detectProbing(events, state, config)).toHaveLength(0);
  });

  it('keeps separate failure counts per source so one busy server does not mask another', () => {
    const state = createMcpWatcherState();
    const events = [
      makeConnectionAttempt({ serverId: 'server-a', outcome: 'rejected', occurredAt: at(0) }),
      makeConnectionAttempt({ serverId: 'server-a', outcome: 'rejected', occurredAt: at(1_000) }),
      makeConnectionAttempt({ serverId: 'server-a', outcome: 'rejected', occurredAt: at(2_000) }),
      makeConnectionAttempt({ serverId: 'server-b', outcome: 'rejected', occurredAt: at(0) }),
    ];

    const findings = detectProbing(events, state, config);

    expect(findings).toHaveLength(1);
    expect(findings[0]?.source).toBe('server-a');
  });

  it('does not count a successful connection as a failure', () => {
    const state = createMcpWatcherState();
    const events = [
      makeConnectionAttempt({ serverId: 'server-7', outcome: 'ok', occurredAt: at(0) }),
      makeConnectionAttempt({ serverId: 'server-7', outcome: 'ok', occurredAt: at(1_000) }),
      makeConnectionAttempt({ serverId: 'server-7', outcome: 'ok', occurredAt: at(2_000) }),
    ];

    expect(detectProbing(events, state, config)).toHaveLength(0);
  });

  it('ignores tool-invocation events (no connection outcome to probe)', () => {
    const state = createMcpWatcherState();
    expect(detectProbing([makeToolInvocation()], state, config)).toHaveLength(0);
  });
});
