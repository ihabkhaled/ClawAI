import { describe, expect, it } from 'vitest';
import { checkAutoActionGuard, CORRELATION_MIN_DOMAINS, MIN_CONFIDENCE } from '../confidence-guard';
import type { WatchdogEventRecord, WatchdogFindingDocument } from '../types';
import { AutoActionType } from '../action-catalog';

const NOW = new Date('2026-12-05T12:00:00.000Z');

function finding(overrides: Partial<WatchdogFindingDocument> = {}): WatchdogFindingDocument {
  return {
    id: 'finding-1',
    domain: 'ai-analysis',
    source: '203.0.113.42',
    recommendedAction: 'auto-act',
    confidence: 0.95,
    summary: 'Credential-stuffing pattern detected.',
    detectedAt: NOW,
    evidence: {},
    proposedAction: { type: AutoActionType.RateLimitSourceIp, target: '203.0.113.42' },
    ...overrides,
  };
}

function event(overrides: Partial<WatchdogEventRecord> = {}): WatchdogEventRecord {
  return {
    id: 'evt-1',
    domain: 'log',
    severity: 'suspicious',
    source: '203.0.113.42',
    detectedAt: NOW,
    summary: 'auth-failure-burst',
    ...overrides,
  };
}

describe('checkAutoActionGuard', () => {
  it('fails on confidence alone, even with plenty of correlation', () => {
    const result = checkAutoActionGuard({
      finding: finding({ confidence: MIN_CONFIDENCE - 0.01 }),
      recentEvents: [event({ id: 'e1', domain: 'log' }), event({ id: 'e2', domain: 'network' })],
      now: NOW,
    });
    expect(result.passed).toBe(false);
    expect(result.reason).toMatch(/confidence/i);
  });

  it('fails a single-domain signal even at maximum confidence (one watcher is never enough)', () => {
    const result = checkAutoActionGuard({
      finding: finding({ confidence: 1 }),
      recentEvents: [
        event({ id: 'e1', domain: 'log' }),
        event({ id: 'e2', domain: 'log' }), // same domain twice: still only 1 independent domain
      ],
      now: NOW,
    });
    expect(result.passed).toBe(false);
    expect(result.correlatedDomains).toEqual(['log']);
  });

  it('fails when the only correlating events are for a different source (framing attempt)', () => {
    const result = checkAutoActionGuard({
      finding: finding({ source: '203.0.113.42' }),
      recentEvents: [
        event({ id: 'e1', domain: 'log', source: '198.51.100.9' }), // different, innocent IP
        event({ id: 'e2', domain: 'network', source: '198.51.100.9' }),
      ],
      now: NOW,
    });
    expect(result.passed).toBe(false);
    expect(result.correlatedDomains).toEqual([]);
  });

  it('fails when correlating events are outside the time window', () => {
    const windowMs = 5 * 60_000;
    const stale = new Date(NOW.getTime() - windowMs - 1);
    const result = checkAutoActionGuard({
      finding: finding(),
      recentEvents: [
        event({ id: 'e1', domain: 'log', detectedAt: stale }),
        event({ id: 'e2', domain: 'network', detectedAt: stale }),
      ],
      now: NOW,
      correlationWindowMs: windowMs,
    });
    expect(result.passed).toBe(false);
  });

  it('passes with high confidence and >= 2 independent domains within the window', () => {
    const result = checkAutoActionGuard({
      finding: finding({ confidence: 0.92 }),
      recentEvents: [
        event({ id: 'e1', domain: 'log' }),
        event({ id: 'e2', domain: 'network' }),
        event({ id: 'e3', domain: 'network' }), // extra same-domain event shouldn't matter
      ],
      now: NOW,
    });
    expect(result.passed).toBe(true);
    expect(result.correlatedDomains.sort()).toEqual(['log', 'network']);
    expect(result.correlatedEventIds.sort()).toEqual(['e1', 'e2', 'e3']);
  });

  it('CORRELATION_MIN_DOMAINS and MIN_CONFIDENCE match the documented security bar', () => {
    expect(MIN_CONFIDENCE).toBe(0.9);
    expect(CORRELATION_MIN_DOMAINS).toBe(2);
  });
});
