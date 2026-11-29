import type { HighlightPlanPolicy, HighlightPolicyConfig } from '@claw/shared-types';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';

import { seededPolicy } from '../../jobs/__tests__/fixtures/highlight-world.fixture';
import {
  highlightPlanPolicySchema,
  highlightPolicySchema,
} from '../schemas/highlight-policy.schema';

const seed = (): HighlightPolicyConfig => seededPolicy({ featureEnabled: false });

function plan(slug: string): HighlightPlanPolicy {
  const found = seed().plans[slug];
  if (!found) throw new Error(`no ${slug}`);
  return found;
}

function withPlan(slug: string, changes: Partial<HighlightPlanPolicy>): HighlightPolicyConfig {
  const config = seed();
  return { ...config, plans: { ...config.plans, [slug]: { ...plan(slug), ...changes } } };
}

describe('highlightPolicySchema and the seed', () => {
  it('accepts the seeded policy and keeps every value of it', () => {
    const parsed = highlightPolicySchema.parse(seed());
    expect(parsed).toEqual(seed());
  });

  it('is pinned to HighlightPolicyConfig in both directions', () => {
    expectTypeOf<z.output<typeof highlightPolicySchema>>().toEqualTypeOf<HighlightPolicyConfig>();
    expectTypeOf<z.output<typeof highlightPlanPolicySchema>['jobsPerMonth']>().toEqualTypeOf<
      HighlightPlanPolicy['jobsPerMonth']
    >();
    expect(Object.keys(highlightPlanPolicySchema.shape).sort()).toEqual(
      Object.keys(plan('pro')).sort(),
    );
  });

  it.each(Object.keys(seed()))('requires the key %s', (key) => {
    const config = Object.fromEntries(Object.entries(seed()).filter(([name]) => name !== key));
    expect(highlightPolicySchema.safeParse(config).success).toBe(false);
  });

  it('refuses an unknown key instead of dropping it', () => {
    expect(highlightPolicySchema.safeParse({ ...seed(), secretPrice: 1 }).success).toBe(false);
    const extra = withPlan('pro', {});
    const broken = { ...extra, plans: { ...extra.plans, pro: { ...plan('pro'), extra: true } } };
    expect(highlightPolicySchema.safeParse(broken).success).toBe(false);
  });

  it('allows a zero price on the free plan or a disabled plan only', () => {
    const unpriced = { priceMicroUsdPerSourceMinute: 0, priceMicroUsdPerRendition: 0 };
    expect(highlightPolicySchema.safeParse(withPlan('pro', unpriced)).success).toBe(false);
    expect(
      highlightPolicySchema.safeParse(withPlan('pro', { priceMicroUsdPerRendition: 0 })).success,
    ).toBe(false);
    expect(
      highlightPolicySchema.safeParse(withPlan('pro', { ...unpriced, enabled: false })).success,
    ).toBe(true);
    expect(highlightPolicySchema.safeParse(withPlan('free', unpriced)).success).toBe(true);
  });

  it.each<[string, Partial<HighlightPolicyConfig>]>([
    ['an enabled default plan', { defaultPlan: { ...plan('pro'), enabled: true } }],
    ['no admin row', { plans: { pro: plan('pro') } }],
    ['a prototype slug', { plans: { ...seed().plans, ['__proto__x']: plan('pro') } }],
    ['an approval above 100 USD', { maxApprovedMaxMicroUsd: 100_000_001 }],
    ['a default approval above the maximum', { maxApprovedMaxMicroUsd: 1 }],
    ['clip lengths out of order', { defaultClipMinMs: 90_000, defaultClipMaxMs: 60_000 }],
    ['a clip above the ceiling', { maxClipMs: 180_001 }],
    ['fewer than three picks', { minPickedModels: 2 }],
    ['one judge', { minJudgeModels: 1 }],
    ['jobs kept shorter than clips', { jobRetentionDays: 3 }],
    ['an unknown platform', { deniedPlatforms: ['EVILTUBE'] }],
    ['an empty model chain', { platformModelChains: { vision: [], text: [] } }],
  ])('refuses %s', (_name, overrides) => {
    expect(highlightPolicySchema.safeParse({ ...seed(), ...overrides }).success).toBe(false);
  });

  it.each<[keyof HighlightPlanPolicy, number]>([
    ['maxSourceSeconds', 21_601],
    ['maxClips', 51],
    ['maxOutputHeight', 2160],
    ['priceMicroUsdPerRendition', 100_000_001],
    // Ten minutes of this price would be one hold above 100 USD.
    ['priceMicroUsdPerSourceMinute', 10_000_001],
    ['jobsPerDay', -1],
    ['concurrentJobs', 1.5],
  ])('refuses a plan with %s = %d', (key, value) => {
    expect(highlightPolicySchema.safeParse(withPlan('pro', { [key]: value })).success).toBe(false);
  });
});
