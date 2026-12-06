import { describe, expect, it } from 'vitest';

import { createMcpWatcherState, type McpInvocationOutcome } from '../../types.js';
import { detectDeniedBurst } from '../denied-burst.detector.js';
import { makeToolInvocation } from './fixtures.js';

const config = { deniedBurstThreshold: 2, deniedBurstWindowMs: 60_000 };
const call = (ms: number, outcome: McpInvocationOutcome) =>
  makeToolInvocation({ occurredAt: new Date(ms), userHash: 'u1', outcome });

describe('detectDeniedBurst', () => {
  it('ignores successful calls', () => {
    const events = [0, 1, 2, 3].map((ms) => call(ms, 'OK'));
    expect(detectDeniedBurst(events, createMcpWatcherState(), config)).toHaveLength(0);
  });

  it('flags repeated denied calls as suspicious', () => {
    const events = [call(0, 'DENIED'), call(1, 'CONSENT_DECLINED'), call(2, 'ERROR')];
    const findings = detectDeniedBurst(events, createMcpWatcherState(), config);
    expect(findings).toHaveLength(2);
    expect(findings[0]).toMatchObject({ kind: 'denied-call-burst', severity: 'suspicious' });
  });

  it('raises a burst that ends in a BLOCKED call to confirmed-threat', () => {
    const events = [call(0, 'DENIED'), call(1, 'DENIED'), call(2, 'BLOCKED')];
    const findings = detectDeniedBurst(events, createMcpWatcherState(), config);
    expect(findings[0]?.severity).toBe('confirmed-threat');
  });

  it('never puts arguments in the evidence', () => {
    const events = [call(0, 'DENIED'), call(1, 'DENIED'), call(2, 'DENIED')];
    const findings = detectDeniedBurst(events, createMcpWatcherState(), config);
    expect(JSON.stringify(findings)).not.toContain('notes.txt');
  });
});
