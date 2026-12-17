import { describe, expect, it } from 'vitest';

import { shareOfBudget } from '../utilities/deep-job-budget-share.utility';

describe('shareOfBudget', () => {
  it('hands every read a share and never more than is left in all', () => {
    const shares = shareOfBudget(3, () => 1000);
    expect([shares.take(), shares.take(), shares.take()]).toEqual([333, 333, 334]);
  });

  it('lets a later read use what a finished one did not spend', () => {
    let left = 1000;
    const shares = shareOfBudget(2, () => left);
    const first = shares.take();
    left -= 100;
    shares.giveBack(first);

    expect(first).toBe(500);
    expect(shares.take()).toBe(900);
  });

  it('gives nothing once the money is used up', () => {
    expect(shareOfBudget(2, () => 0).take()).toBe(0);
    expect(shareOfBudget(2, () => -50).take()).toBe(0);
  });

  it('sets no limit when the job has no cap', () => {
    const shares = shareOfBudget(2, () => null);
    expect(shares.take()).toBeNull();
    shares.giveBack(null);
    expect(shares.take()).toBeNull();
  });

  it('stays inside the money when more reads ask than were counted', () => {
    const shares = shareOfBudget(0, () => 10);
    expect([shares.take(), shares.take()]).toEqual([10, 0]);
  });
});
