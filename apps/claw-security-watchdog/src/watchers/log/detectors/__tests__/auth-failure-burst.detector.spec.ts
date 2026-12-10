import { describe, expect, it } from 'vitest';
import { AuthFailureBurstDetector } from '../auth-failure-burst.detector';

const config = { authFailureBurstThreshold: 5, authFailureBurstWindowMs: 60_000 };

describe('AuthFailureBurstDetector', () => {
  it('stays quiet below the threshold', () => {
    const detector = new AuthFailureBurstDetector(config);
    let finding = null;
    for (let i = 0; i < 4; i += 1) {
      finding = detector.observeAuthFailure('198.51.100.9', 1_000 * i);
    }
    expect(finding).toBeNull();
  });

  it('flags a burst of failures from one source within the window as suspicious', () => {
    const detector = new AuthFailureBurstDetector(config);
    let finding = null;
    for (let i = 0; i < 5; i += 1) {
      finding = detector.observeAuthFailure('198.51.100.9', 1_000 * i);
    }
    expect(finding).not.toBeNull();
    expect(finding?.severity).toBe('suspicious');
    expect(finding?.kind).toBe('auth-failure-burst');
    expect(finding?.source).toBe('198.51.100.9');
    expect(finding?.outcome).toBe('refused');
  });

  it('does not count failures from different sources together', () => {
    const detector = new AuthFailureBurstDetector(config);
    let finding = null;
    for (let i = 0; i < 4; i += 1) {
      finding = detector.observeAuthFailure('198.51.100.9', 1_000 * i);
    }
    finding = detector.observeAuthFailure('203.0.113.1', 5_000);
    expect(finding).toBeNull();
  });

  it('drops failures that fall outside the sliding window', () => {
    const detector = new AuthFailureBurstDetector(config);
    for (let i = 0; i < 4; i += 1) {
      detector.observeAuthFailure('198.51.100.9', 1_000 * i);
    }
    // Far beyond the 60s window: the earlier 4 failures should have aged out.
    const finding = detector.observeAuthFailure('198.51.100.9', 10_000_000);
    expect(finding).toBeNull();
  });

  it('escalates to confirmed-threat when a success follows a live burst', () => {
    const detector = new AuthFailureBurstDetector(config);
    for (let i = 0; i < 5; i += 1) {
      detector.observeAuthFailure('198.51.100.9', 1_000 * i);
    }
    const finding = detector.observeAuthSuccess('198.51.100.9', 6_000);
    expect(finding).not.toBeNull();
    expect(finding?.severity).toBe('confirmed-threat');
    expect(finding?.kind).toBe('auth-failure-burst-then-success');
    // A login got through: this must never read as refused.
    expect(finding?.outcome).toBeUndefined();
  });

  it('does not escalate a success with no preceding burst', () => {
    const detector = new AuthFailureBurstDetector(config);
    const finding = detector.observeAuthSuccess('198.51.100.9', 1_000);
    expect(finding).toBeNull();
  });
});
