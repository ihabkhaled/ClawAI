import type {
  HighlightPlanPolicy,
  HighlightPolicyConfig,
  HighlightPolicySettings,
} from '@claw/shared-types';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';

import { seededPolicy } from '../../jobs/__tests__/fixtures/highlight-world.fixture';
import { HIGHLIGHT_POLICY_BOUNDS } from '../constants/highlight-policy-bounds.constants';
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

  // The strict schema makes an older server refuse a new key: both are optional, a version without
  // them parses unchanged, and nothing (the seed included) writes them on its own.
  it('accepts the optional settings, adds neither on its own and refuses them out of range', () => {
    const parsed = highlightPolicySchema.parse(seed());
    expect(parsed).not.toHaveProperty('platformFreeDailyBudgetMicroUsd');
    expect(parsed).not.toHaveProperty('probesPerUserPerDay');
    const added = { platformFreeDailyBudgetMicroUsd: 5_000_000, probesPerUserPerDay: 60 };
    expect(highlightPolicySchema.parse({ ...seed(), ...added })).toMatchObject(added);
    for (const bad of [
      { platformFreeDailyBudgetMicroUsd: -1 },
      { probesPerUserPerDay: 0 },
      { probesPerUserPerDay: 10_001 },
    ]) {
      expect(highlightPolicySchema.safeParse({ ...seed(), ...bad }).success).toBe(false);
    }
  });

  it('is pinned to HighlightPolicySettings in both directions', () => {
    expectTypeOf<z.output<typeof highlightPolicySchema>>().toEqualTypeOf<HighlightPolicySettings>();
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

  it.each<[string, Partial<HighlightPolicySettings>]>([
    ['an enabled default plan', { defaultPlan: { ...plan('pro'), enabled: true } }],
    ['no admin row', { plans: { pro: plan('pro') } }],
    ['a prototype slug', { plans: { ...seed().plans, ['__proto__x']: plan('pro') } }],
    ['an approval above 100 USD', { maxApprovedMaxMicroUsd: 100_000_001 }],
    ['a default approval above the maximum', { maxApprovedMaxMicroUsd: 1 }],
    ['clip lengths out of order', { defaultClipMinMs: 90_000, defaultClipMaxMs: 60_000 }],
    ['a clip above the ceiling', { maxClipMs: 180_001 }],
    ['fewer than three picks', { minPickedModels: 2 }],
    ['one judge', { minJudgeModels: 1 }],
    ['jobs kept shorter than the results', { jobRetentionDays: 1, resultRetentionHours: 25 }],
    ['results kept for no time', { resultRetentionHours: 0 }],
    ['results kept longer than a week', { resultRetentionHours: 169 }],
    ['half an hour of results', { resultRetentionHours: 0.5 }],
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

// The admin editor is sent these bounds, so they must be the ones the validator enforces.
describe('HIGHLIGHT_POLICY_BOUNDS', () => {
  const numberKeys = (value: object): string[] =>
    Object.entries(value)
      .filter(([, item]) => item === null || typeof item === 'number')
      .map(([key]) => key)
      .sort();

  const issuePaths = (config: unknown): string[] =>
    highlightPolicySchema.safeParse(config).error?.issues.map((found) => found.path.join('.')) ??
    [];

  it('covers every number of the policy and of a plan', () => {
    expect(Object.keys(HIGHLIGHT_POLICY_BOUNDS.global).sort()).toEqual(numberKeys(seed()));
    expect(Object.keys(HIGHLIGHT_POLICY_BOUNDS.plan).sort()).toEqual(numberKeys(plan('pro')));
  });

  it.each(Object.entries(HIGHLIGHT_POLICY_BOUNDS.global))(
    'refuses %s just outside its range',
    (key, bound) => {
      expect(issuePaths({ ...seed(), [key]: bound.min - 1 })).toContain(key);
      expect(issuePaths({ ...seed(), [key]: bound.max + 1 })).toContain(key);
    },
  );

  it.each(Object.entries(HIGHLIGHT_POLICY_BOUNDS.plan))(
    'refuses a plan %s just outside its range',
    (key, bound) => {
      const path = `plans.pro.${key}`;
      expect(issuePaths(withPlan('pro', { [key]: bound.min - 1 }))).toContain(path);
      expect(issuePaths(withPlan('pro', { [key]: bound.max + 1 }))).toContain(path);
    },
  );

  it('names the only output heights there are', () => {
    expect(HIGHLIGHT_POLICY_BOUNDS.plan.maxOutputHeight.allowed).toEqual([720, 1080]);
    expect(issuePaths(withPlan('pro', { maxOutputHeight: 900 }))).toContain(
      'plans.pro.maxOutputHeight',
    );
  });
});

describe('the optional speech chains (2026-12-13)', () => {
  const entry = { connector: 'GEMINI', model: 'gemini-3.5-flash', style: 'OPENAI_COMPAT' };
  const withChains = (extra: Record<string, unknown>): unknown => {
    const config = seed();
    return { ...config, platformModelChains: { ...config.platformModelChains, ...extra } };
  };

  it('is absent from the seed, and a version without them parses unchanged', () => {
    const parsed = highlightPolicySchema.parse(seed());
    expect(parsed.platformModelChains).not.toHaveProperty('speech');
    expect(parsed.platformModelChains).not.toHaveProperty('speechClip');
  });

  it('accepts a speech and a clip chain of one to the chain limit', () => {
    const parsed = highlightPolicySchema.parse(
      withChains({ speech: [entry], speechClip: [entry] }),
    );
    expect(parsed.platformModelChains.speech).toEqual([entry]);
    expect(parsed.platformModelChains.speechClip).toEqual([entry]);
  });

  it('refuses an empty chain, an unknown key and a chain entry with an extra field', () => {
    expect(highlightPolicySchema.safeParse(withChains({ speech: [] })).success).toBe(false);
    expect(highlightPolicySchema.safeParse(withChains({ speeches: [entry] })).success).toBe(false);
    expect(
      highlightPolicySchema.safeParse(withChains({ speech: [{ ...entry, key: 'x' }] })).success,
    ).toBe(false);
  });
});
