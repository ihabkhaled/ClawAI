import { describe, expect, it } from 'vitest';
import { SelfRequestThrottle } from '../self-throttle';

describe('SelfRequestThrottle', () => {
  it('allows requests under the limit', () => {
    const throttle = new SelfRequestThrottle({ windowMs: 1_000, maxRequestsPerWindow: 3 });
    expect(throttle.recordRequest('1.2.3.4').allowed).toBe(true);
    expect(throttle.recordRequest('1.2.3.4').allowed).toBe(true);
    expect(throttle.recordRequest('1.2.3.4').allowed).toBe(true);
  });

  it('blocks requests once the per-window limit is exceeded (self-defense against flooding)', () => {
    const throttle = new SelfRequestThrottle({ windowMs: 1_000, maxRequestsPerWindow: 2 });
    expect(throttle.recordRequest('1.2.3.4').allowed).toBe(true);
    expect(throttle.recordRequest('1.2.3.4').allowed).toBe(true);
    const third = throttle.recordRequest('1.2.3.4');
    expect(third.allowed).toBe(false);
    expect(third.retryAfterMs).toBeGreaterThan(0);
  });

  it('tracks each key independently', () => {
    const throttle = new SelfRequestThrottle({ windowMs: 1_000, maxRequestsPerWindow: 1 });
    expect(throttle.recordRequest('1.2.3.4').allowed).toBe(true);
    expect(throttle.recordRequest('5.6.7.8').allowed).toBe(true);
    expect(throttle.recordRequest('1.2.3.4').allowed).toBe(false);
  });

  it('resets the window after it elapses', () => {
    let now = 0;
    const throttle = new SelfRequestThrottle({
      windowMs: 1_000,
      maxRequestsPerWindow: 1,
      now: () => now,
    });
    expect(throttle.recordRequest('1.2.3.4').allowed).toBe(true);
    expect(throttle.recordRequest('1.2.3.4').allowed).toBe(false);

    now = 1_001;
    expect(throttle.recordRequest('1.2.3.4').allowed).toBe(true);
  });

  it('never remembers more sources than its cap, and keeps the recent ones', () => {
    const throttle = new SelfRequestThrottle({
      windowMs: 60_000,
      maxRequestsPerWindow: 1,
      maxKeys: 3,
    });
    for (let index = 0; index < 100; index += 1) throttle.recordRequest(`source-${index}`);
    expect(throttle.trackedKeys()).toBe(3);
    expect(throttle.recordRequest('source-99').allowed).toBe(false);
  });

  it('isFlooding reports the current state without consuming a slot', () => {
    const throttle = new SelfRequestThrottle({ windowMs: 1_000, maxRequestsPerWindow: 1 });
    expect(throttle.isFlooding('1.2.3.4')).toBe(false);
    throttle.recordRequest('1.2.3.4');
    throttle.recordRequest('1.2.3.4');
    expect(throttle.isFlooding('1.2.3.4')).toBe(true);
  });
});
