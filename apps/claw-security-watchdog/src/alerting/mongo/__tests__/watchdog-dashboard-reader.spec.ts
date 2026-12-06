import { describe, expect, it } from 'vitest';
import { toActionOutcome, toActionSummary } from '../watchdog-dashboard-reader';
import type { AutoActionAuditRecord } from '../../../auto-action/watchdog-actions-repository';

describe('toActionOutcome', () => {
  it.each([
    [true, 'dry-run', 'SIMULATED'],
    [false, 'dry-run', 'SIMULATED'],
    [false, 'executed', 'SUCCEEDED'],
    [false, 'undo-executed', 'SUCCEEDED'],
    [false, 'execution-failed', 'FAILED'],
    [false, 'undo-failed', 'FAILED'],
    [false, 'rejected-guard-failed', 'FAILED'],
    [false, 'rejected-not-whitelisted', 'FAILED'],
  ] as const)('dryRun=%s status=%s reads %s', (dryRun, status, outcome) => {
    expect(toActionOutcome({ dryRun, status })).toBe(outcome);
  });
});

describe('toActionSummary', () => {
  it('exposes the justification as the description and an ISO time, and nothing else', () => {
    const record = {
      id: 'a1',
      actionId: 'act',
      findingId: 'f1',
      domain: 'nginx',
      source: 's',
      actionType: 'BAN_IP',
      target: '203.0.113.9',
      confidence: 0.9,
      correlatedDomains: [],
      correlatedEventIds: [],
      decidedAt: new Date('2026-12-06T01:02:03.000Z'),
      dryRun: true,
      status: 'dry-run',
      justification: 'Repeated probing from one address.',
      undoAfterMs: 1,
      undoScheduledAt: null,
      undoExecutedAt: null,
    } as unknown as AutoActionAuditRecord;

    expect(toActionSummary(record)).toEqual({
      id: 'a1',
      domain: 'nginx',
      actionType: 'BAN_IP',
      description: 'Repeated probing from one address.',
      dryRun: true,
      outcome: 'SIMULATED',
      createdAt: '2026-12-06T01:02:03.000Z',
      source: 'auto-action',
      target: '203.0.113.9',
    });
  });
});
