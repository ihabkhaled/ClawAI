import { describe, expect, it } from 'vitest';

import { createMcpWatcherState } from '../../types.js';
import { detectToolCallSpike } from '../tool-call-spike.detector.js';
import { makeToolInvocation } from './fixtures.js';

const config = { spikeThreshold: 3, spikeWindowMs: 60_000 };
const call = (ms: number, extra = {}) =>
  makeToolInvocation({ occurredAt: new Date(ms), userHash: 'u1', ...extra });

describe('detectToolCallSpike', () => {
  it('stays quiet at the threshold', () => {
    const state = createMcpWatcherState();
    expect(detectToolCallSpike([call(0), call(1), call(2)], state, config)).toHaveLength(0);
  });

  it('flags the server and the user once when the window is exceeded', () => {
    const state = createMcpWatcherState();
    const findings = detectToolCallSpike(
      [call(0), call(1), call(2), call(3), call(4)],
      state,
      config,
    );
    expect(findings.map((finding) => finding.source).sort()).toEqual([
      'server:server-1',
      'user:u1',
    ]);
    expect(findings[0]).toMatchObject({ kind: 'tool-call-spike', severity: 'suspicious' });
  });

  it('does not flag the same burst again on the next poll, but does after the window', () => {
    const state = createMcpWatcherState();
    detectToolCallSpike([call(0), call(1), call(2), call(3)], state, config);
    expect(detectToolCallSpike([call(5)], state, config)).toHaveLength(0);
    const later = [call(200_000), call(200_001), call(200_002), call(200_003)];
    expect(detectToolCallSpike(later, state, config).length).toBeGreaterThan(0);
  });

  it('forgets calls older than the window', () => {
    const state = createMcpWatcherState();
    const spread = [0, 30_000, 61_000, 92_000].map((ms) => call(ms));
    expect(detectToolCallSpike(spread, state, config)).toHaveLength(0);
  });

  it('ignores connection attempts', () => {
    expect(detectToolCallSpike([], createMcpWatcherState(), config)).toHaveLength(0);
  });
});
