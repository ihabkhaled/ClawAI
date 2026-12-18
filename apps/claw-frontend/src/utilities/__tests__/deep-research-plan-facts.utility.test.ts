import { describe, expect, it } from 'vitest';

import type { PublicPlan } from '@/types/public-pricing.types';
import {
  buildDeepResearchPlanFacts,
  fillTemplate,
} from '@/utilities/deep-research-plan-facts.utility';

function plan(over: Partial<PublicPlan> & { slug: string; displayOrder: number }): PublicPlan {
  return { name: over.slug, ...over } as PublicPlan;
}

describe('buildDeepResearchPlanFacts', () => {
  it('is null when the catalogue could not be read', () => {
    expect(buildDeepResearchPlanFacts(null)).toBeNull();
  });

  it('is null while no plan carries the field: that IS the not-launched state', () => {
    expect(buildDeepResearchPlanFacts([plan({ slug: 'free', displayOrder: 0 })])).toBeNull();
    expect(buildDeepResearchPlanFacts([])).toBeNull();
  });

  it('reads the allowance of every plan in plan order, keeping null (no cap) and 0 (none)', () => {
    const facts = buildDeepResearchPlanFacts([
      plan({ slug: 'pro', displayOrder: 3, deepResearchJobsPerMonth: null }),
      plan({ slug: 'free', displayOrder: 0, deepResearchJobsPerMonth: 7 }),
      plan({ slug: 'off', displayOrder: 1, deepResearchJobsPerMonth: 0 }),
    ]);

    expect(facts?.plans.map((p) => [p.slug, p.jobsPerMonth])).toEqual([
      ['free', 7],
      ['off', 0],
      ['pro', null],
    ]);
    expect(facts?.overagePriceMicroUsd).toBeNull();
  });

  it('carries the money cap per job of each plan, null when the catalogue has none', () => {
    const facts = buildDeepResearchPlanFacts([
      plan({
        slug: 'free',
        displayOrder: 0,
        deepResearchJobsPerMonth: 2,
        deepResearchMaxCostMicroUsdPerJob: 1_000_000,
      }),
      plan({ slug: 'pro', displayOrder: 1, deepResearchJobsPerMonth: 20 }),
    ]);

    expect(facts?.plans.map((p) => p.maxCostMicroUsdPerJob)).toEqual([1_000_000, null]);
  });

  it('reads the price above the allowance from the catalogue, and ignores a zero or missing one', () => {
    const priced = buildDeepResearchPlanFacts([
      plan({
        slug: 'free',
        displayOrder: 0,
        deepResearchJobsPerMonth: 1,
        deepResearchOveragePriceMicroUsd: 2_500_000,
      }),
    ]);
    const unpriced = buildDeepResearchPlanFacts([
      plan({
        slug: 'free',
        displayOrder: 0,
        deepResearchJobsPerMonth: 1,
        deepResearchOveragePriceMicroUsd: 0,
      }),
    ]);

    expect(priced?.overagePriceMicroUsd).toBe(2_500_000);
    expect(unpriced?.overagePriceMicroUsd).toBeNull();
  });
});

describe('formatting', () => {
  it('fills every placeholder and leaves other braces alone', () => {
    expect(fillTemplate('{count} a month, {count} again', { count: '5' })).toBe(
      '5 a month, 5 again',
    );
    expect(fillTemplate('no placeholder {other}', { count: '5' })).toBe('no placeholder {other}');
  });
});
