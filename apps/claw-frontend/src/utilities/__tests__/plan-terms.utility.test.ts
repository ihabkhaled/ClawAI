import { describe, expect, it } from 'vitest';

import {
  withValidAdminTerms,
  withValidCostLimit,
  withValidPlanTerms,
} from '@/utilities/plan-terms.utility';

describe('plan terms at the edge', () => {
  it('leaves an answer without the fields exactly as it was', () => {
    const answer = { userId: 'u1' };

    expect(withValidPlanTerms(answer)).toBe(answer);
    expect(withValidAdminTerms(answer)).toBe(answer);
    expect(withValidCostLimit(answer)).toBe(answer);
  });

  it('keeps well-formed values and null', () => {
    const own = { planTerms: { priceVersion: 2, monthlyCreditMicroUsd: '2800000' } };
    const admin = {
      terms: { priceVersion: 2, monthlyCreditMicroUsd: '0', monthlyCostLimitMicroUsd: null },
    };

    expect(withValidPlanTerms(own)).toEqual(own);
    expect(withValidAdminTerms(admin)).toEqual(admin);
    expect(withValidPlanTerms({ planTerms: null })).toEqual({ planTerms: null });
    expect(withValidCostLimit({ costLimitPercentBps: 2000 })).toEqual({
      costLimitPercentBps: 2000,
    });
    expect(withValidCostLimit({ costLimitPercentBps: null })).toEqual({
      costLimitPercentBps: null,
    });
  });

  it('turns a malformed value into "not sent", never into a number', () => {
    for (const monthlyCreditMicroUsd of [2_800_000, '-1', '1.5', '']) {
      expect(withValidPlanTerms({ planTerms: { priceVersion: 1, monthlyCreditMicroUsd } })).toEqual(
        { planTerms: null },
      );
    }
    expect(withValidAdminTerms({ terms: { priceVersion: 1 } })).toEqual({ terms: null });
    expect(withValidCostLimit({ costLimitPercentBps: 20_000, id: 'p' })).toEqual({ id: 'p' });
    expect(withValidCostLimit({ costLimitPercentBps: '2000', id: 'p' })).toEqual({ id: 'p' });
  });
});
