import { describe, expect, it } from 'vitest';
import { ErrorRateSpikeDetector } from '../error-rate-spike.detector';

const config = {
  errorRateSpikeWindowMs: 10_000,
  errorRateSpikeBaselineWindowMs: 100_000,
  errorRateSpikeMinCount: 5,
  errorRateSpikeMultiplier: 3,
};

describe('ErrorRateSpikeDetector', () => {
  it('stays quiet when the recent count is below the absolute floor', () => {
    const detector = new ErrorRateSpikeDetector(config);
    let finding = null;
    for (let i = 0; i < 4; i += 1) {
      finding = detector.observeError('app.log', i * 1_000);
    }
    expect(finding).toBeNull();
  });

  it('flags a spike once the recent window clears the floor and the baseline multiplier', () => {
    const detector = new ErrorRateSpikeDetector(config);
    const findings = [];
    // A burst of errors all inside the 10s recent window, with no older baseline history.
    for (let i = 0; i < 6; i += 1) {
      findings.push(detector.observeError('app.log', i * 1_000));
    }
    // Once, on the line that reached the floor.
    expect(findings.filter(Boolean)).toHaveLength(1);
    const finding = findings[4];
    expect(finding?.severity).toBe('suspicious');
    expect(finding?.kind).toBe('error-rate-spike');
  });

  it('does not flag a steady error rate that matches its own baseline', () => {
    const detector = new ErrorRateSpikeDetector(config);
    let finding = null;
    // One error every 10s for a long time: each "recent window" always has ~1, matching the baseline.
    for (let i = 0; i < 20; i += 1) {
      finding = detector.observeError('app.log', i * 10_000);
    }
    expect(finding).toBeNull();
  });
});
