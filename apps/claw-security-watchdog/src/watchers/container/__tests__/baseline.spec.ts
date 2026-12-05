import { describe, expect, it } from 'vitest';

import { RestartTracker, RollingBaseline } from '../baseline';

describe('RollingBaseline', () => {
  it('reports zero mean/stddev with no samples', () => {
    const baseline = new RollingBaseline(5);
    expect(baseline.sampleCount).toBe(0);
    expect(baseline.mean).toBe(0);
    expect(baseline.stddev).toBe(0);
  });

  it('computes mean and stddev over recorded samples', () => {
    const baseline = new RollingBaseline(10);
    for (const value of [2, 4, 4, 4, 5, 5, 7, 9]) baseline.record(value);

    expect(baseline.sampleCount).toBe(8);
    expect(baseline.mean).toBeCloseTo(5, 5);
    expect(baseline.stddev).toBeCloseTo(2, 5);
  });

  it('drops the oldest sample once past capacity', () => {
    const baseline = new RollingBaseline(3);
    baseline.record(1);
    baseline.record(1);
    baseline.record(1);
    expect(baseline.mean).toBeCloseTo(1, 5);

    baseline.record(100); // pushes the first `1` out
    expect(baseline.sampleCount).toBe(3);
    expect(baseline.mean).toBeCloseTo((1 + 1 + 100) / 3, 5);
  });
});

describe('RestartTracker', () => {
  it('counts zero restarts on the first observation (no previous reading to compare against)', () => {
    const tracker = new RestartTracker();
    const count = tracker.recordAndCountInWindow('c1', 0, 1_000, 60_000);
    expect(count).toBe(0);
  });

  it('counts new restarts as the delta between consecutive readings', () => {
    const tracker = new RestartTracker();
    tracker.recordAndCountInWindow('c1', 0, 0, 60_000);
    const count = tracker.recordAndCountInWindow('c1', 2, 1_000, 60_000);
    expect(count).toBe(2);
  });

  it('accumulates restarts across multiple polls within the window', () => {
    const tracker = new RestartTracker();
    tracker.recordAndCountInWindow('c1', 0, 0, 60_000);
    tracker.recordAndCountInWindow('c1', 1, 10_000, 60_000);
    const count = tracker.recordAndCountInWindow('c1', 2, 20_000, 60_000);
    expect(count).toBe(2);
  });

  it('drops restarts that have fallen outside the window', () => {
    const tracker = new RestartTracker();
    tracker.recordAndCountInWindow('c1', 0, 0, 60_000);
    tracker.recordAndCountInWindow('c1', 1, 1_000, 60_000); // restart at t=1000
    const count = tracker.recordAndCountInWindow('c1', 1, 70_000, 60_000); // now t=70000, window [10000, 70000]
    expect(count).toBe(0);
  });

  it('keeps separate restart history per container', () => {
    const tracker = new RestartTracker();
    tracker.recordAndCountInWindow('a', 0, 0, 60_000);
    tracker.recordAndCountInWindow('b', 0, 0, 60_000);
    tracker.recordAndCountInWindow('a', 5, 1_000, 60_000);
    const countB = tracker.recordAndCountInWindow('b', 0, 1_000, 60_000);
    expect(countB).toBe(0);
  });

  it('forget() clears history so a reused container id starts fresh', () => {
    const tracker = new RestartTracker();
    tracker.recordAndCountInWindow('c1', 0, 0, 60_000);
    tracker.recordAndCountInWindow('c1', 3, 1_000, 60_000);
    tracker.forget('c1');

    const count = tracker.recordAndCountInWindow('c1', 0, 2_000, 60_000);
    expect(count).toBe(0);
  });
});
