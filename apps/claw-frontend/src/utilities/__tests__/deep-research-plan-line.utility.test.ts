import { DeepResearchJobSize } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import {
  deepResearchPerJobCapLine,
  deepResearchPlanLine,
  toDeepResearchJobSize,
} from '@/utilities/deep-research-plan-line.utility';

const formatPrice = (micro: number): string => `$${(micro / 1_000_000).toFixed(2)}`;

describe('deepResearchPlanLine', () => {
  it('draws nothing when the catalogue serves no count (older service, or not launched)', () => {
    expect(deepResearchPlanLine({ jobsPerMonth: undefined, formatPrice })).toBeNull();
  });

  it('draws nothing for 0, which means the plan includes none', () => {
    expect(
      deepResearchPlanLine({ jobsPerMonth: 0, overagePriceMicroUsd: 1_000_000, formatPrice }),
    ).toBeNull();
  });

  it('says unlimited for null, never a number', () => {
    expect(deepResearchPlanLine({ jobsPerMonth: null, formatPrice })).toEqual({
      key: 'deepResearchPlan.line.unlimited',
    });
  });

  it('draws the count alone while the catalogue serves no price', () => {
    expect(deepResearchPlanLine({ jobsPerMonth: 5, formatPrice })).toEqual({
      key: 'deepResearchPlan.line.limited',
      params: { count: 5 },
    });
    expect(
      deepResearchPlanLine({ jobsPerMonth: 5, overagePriceMicroUsd: null, formatPrice }),
    ).toEqual({ key: 'deepResearchPlan.line.limited', params: { count: 5 } });
  });

  it('adds the price part when the catalogue serves one', () => {
    expect(
      deepResearchPlanLine({ jobsPerMonth: 5, overagePriceMicroUsd: 1_000_000, formatPrice }),
    ).toEqual({
      key: 'deepResearchPlan.line.limitedWithPrice',
      params: { count: 5, price: '$1.00' },
    });
  });

  it.each([0, -5, 1.5, Number.NaN])('ignores an unusable price of %s', (price) => {
    expect(
      deepResearchPlanLine({ jobsPerMonth: 3, overagePriceMicroUsd: price, formatPrice }),
    ).toEqual({ key: 'deepResearchPlan.line.limited', params: { count: 3 } });
  });

  it.each([-1, 2.5, Number.NaN])('draws nothing for a bad count of %s', (count) => {
    expect(deepResearchPlanLine({ jobsPerMonth: count, formatPrice })).toBeNull();
  });
});

describe('toDeepResearchJobSize', () => {
  it('takes the two known sizes', () => {
    expect(toDeepResearchJobSize('LARGE', DeepResearchJobSize.STANDARD)).toBe(
      DeepResearchJobSize.LARGE,
    );
    expect(toDeepResearchJobSize('STANDARD', DeepResearchJobSize.LARGE)).toBe(
      DeepResearchJobSize.STANDARD,
    );
  });

  it('keeps the current size for an unknown one', () => {
    expect(toDeepResearchJobSize('HUGE', DeepResearchJobSize.LARGE)).toBe(
      DeepResearchJobSize.LARGE,
    );
  });
});

describe('deepResearchPerJobCapLine', () => {
  it('formats the served cap', () => {
    expect(deepResearchPerJobCapLine(2_000_000, formatPrice)).toEqual({
      key: 'deepResearchPlan.line.perJobCap',
      params: { amount: '$2.00' },
    });
  });

  it.each([null, undefined, 0, -1, 1.5])('draws nothing for %s', (cap) => {
    expect(deepResearchPerJobCapLine(cap, formatPrice)).toBeNull();
  });
});
