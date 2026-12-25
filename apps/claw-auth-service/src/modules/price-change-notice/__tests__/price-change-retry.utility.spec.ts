import { describe, expect, it } from 'vitest';

import { retryDelayMs } from '../utilities/price-change-retry.utility';

describe('the wait before a refused mail is tried again', () => {
  it('doubles from the base and stops at the ceiling', () => {
    expect([1, 2, 3, 4].map((attempts) => retryDelayMs(attempts, 6, 24) / 3_600_000)).toEqual([
      6, 12, 24, 24,
    ]);
  });

  it('never waits longer than the ceiling, also when the base is above it', () => {
    expect(retryDelayMs(1, 24, 12)).toBe(12 * 3_600_000);
  });
});
