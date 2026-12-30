// The quote and the options of a job: what is on sale, what a start accepts, and the cap each option gets. Made-up numbers.
import {
  DeepResearchPriceLineKey as Key,
  DeepResearchAdmissionOutcome as Outcome,
  DeepResearchPricePolicyVersion as Policy,
  DeepResearchAdmissionReason as Reason,
  DeepResearchEligibilityReason as Why,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import { DEEP_RESEARCH_IMPLEMENTED_OPTIONS } from '../constants/deep-research-price-policy.constants';
import { deepResearchQuoteSchema } from '../dto/deep-research-allowance.dto';
import {
  ask,
  buildHarness,
  DOLLAR,
  type Harness,
  type HarnessOptions,
  NOW,
  WALLET_SETTINGS,
} from './deep-research-allowance.fixture';

const V2 = Policy.ACCEPTED_LIMIT;
const BUDGET = 5_000_000;
const VIDEO = { key: Key.AUDIOVISUAL_VIDEO, priceMicroUsd: 1_000_000, plannedUnits: 10 };
const LANGUAGES = { key: Key.EXTRA_LANGUAGES, priceMicroUsd: 1_000_000, plannedUnits: 4 };
const { settings } = authSettingsRegistry;

const build = (options: HarnessOptions = {}): Harness =>
  buildHarness({
    creditMicroUsd: 20n * DOLLAR,
    implemented: [Policy.INCLUDED_OR_BOUGHT, V2],
    ...options,
    settings: { ...WALLET_SETTINGS, ...options.settings },
  });
const quoteOf = (h: Harness, version: number = V2) =>
  h.service.quote({ userId: 'u1', pricePolicyVersion: version }, NOW);
const start = (over: Record<string, unknown> = {}) => ({
  ...ask('job', true),
  pricePolicyVersion: V2,
  budgetMicroUsd: BUDGET,
  options: [VIDEO, LANGUAGES],
  ...over,
});

describe('Deep research quote', () => {
  it('has no option the released search can run yet, whatever the price settings say', () => {
    expect(DEEP_RESEARCH_IMPLEMENTED_OPTIONS).toEqual([]);
  });

  it('offers the priced options and the smallest limit, and writes nothing', async () => {
    const h = build();

    const answer = await quoteOf(h);

    expect(answer).toEqual({
      reason: null,
      quote: {
        policyVersion: V2,
        options: [VIDEO, LANGUAGES],
        limit: { minMicroUsd: 1_000_000, maxMicroUsd: 20_000_000, suggestedMicroUsd: 1_000_000 },
        creditAvailableMicroUsd: 20_000_000,
        retentionDays: null,
      },
    });
    expect(h.rows).toHaveLength(0);
    expect(h.wallet.available).toBe(20n * DOLLAR);
  });

  it('never offers a limit above the credit', async () => {
    const answer = await quoteOf(build({ creditMicroUsd: 3n * DOLLAR }));

    expect(answer.quote?.limit.maxMicroUsd).toBe(3_000_000);
  });

  it('never offers a limit above what is left of today', async () => {
    const h = build({
      settings: { [settings.deepResearchUserDailyChargeCapMicroUsd.key]: 2_500_000 },
    });

    expect((await quoteOf(h)).quote?.limit.maxMicroUsd).toBe(2_500_000);
  });

  it('does not offer an option priced at 0', async () => {
    const h = build({
      settings: { [settings.deepResearchOptionVideoPriceMicroUsd.key]: 0 },
    });

    expect((await quoteOf(h)).quote?.options).toEqual([LANGUAGES]);
  });

  it.each<[string, HarnessOptions, Why]>([
    ['too little credit', { creditMicroUsd: 999_999n }, Why.NO_CREDIT],
    [
      'the day used up',
      { settings: { [settings.deepResearchUserDailyChargeCapMicroUsd.key]: 999_999 } },
      Why.DAILY_SPEND_LIMIT,
    ],
    [
      'no price set',
      { settings: { [settings.deepResearchGrossMarginBps.key]: 0 } },
      Why.PRICING_UNAVAILABLE,
    ],
    ['a free plan', { plan: { isDefault: true } }, Why.NOT_PAID_PLAN],
    ['an unverified email', { emailVerified: false }, Why.EMAIL_NOT_VERIFIED],
  ])('gives no quote with %s', async (_name, options, reason) => {
    expect(await quoteOf(build(options))).toEqual({ quote: null, reason });
  });

  it.each<[string, HarnessOptions, number]>([
    ['the rule switched off', { implemented: undefined }, V2],
    ['a caller that runs only the older rule', {}, Policy.INCLUDED_OR_BOUGHT],
  ])('says nothing with %s', async (_name, options, version) => {
    expect(await quoteOf(build(options), version)).toEqual({ quote: null, reason: null });
  });

  it('refuses a body that names a user twice over or nothing to run', () => {
    expect(deepResearchQuoteSchema.safeParse({ userId: 'u1' }).success).toBe(false);
    expect(
      deepResearchQuoteSchema.safeParse({ userId: 'u1', pricePolicyVersion: V2, x: 1 }).success,
    ).toBe(false);
  });
});

describe('Deep research options at the start', () => {
  it.each([
    ['a price that is not the one on sale', [{ ...VIDEO, priceMicroUsd: 900_000 }]],
    ['another number of units', [{ ...VIDEO, plannedUnits: 11 }]],
    ['an option the search cannot run', [{ ...VIDEO, key: Key.SECOND_REVIEW }]],
  ])('refuses %s and takes nothing', async (_name, options) => {
    const h = build();

    const answer = await h.service.admit(start({ options }), NOW);

    expect(answer).toMatchObject({
      outcome: Outcome.REFUSED,
      reason: Reason.BUDGET_OUT_OF_RANGE,
      eligibility: Why.OPTIONS_CHANGED,
    });
    expect(h.wallet.available).toBe(20n * DOLLAR);
    expect(h.rows).toHaveLength(0);
  });

  it('refuses options paid out of the smallest job', async () => {
    const h = build();

    const answer = await h.service.admit(start({ budgetMicroUsd: 2_999_999 }), NOW);

    expect(answer.eligibility).toBe(Why.LIMIT_OUT_OF_RANGE);
    expect(h.wallet.available).toBe(20n * DOLLAR);
  });

  it('gives each option a cap from its own price, at the start and on a replay', async () => {
    const h = build();
    // The made-up test rule keeps a quarter of each price, so one dollar pays for three quarters of work.
    const caps = [
      { key: Key.AUDIOVISUAL_VIDEO, maxCostMicroUsd: 750_000 },
      { key: Key.EXTRA_LANGUAGES, maxCostMicroUsd: 750_000 },
    ];

    const first = await h.service.admit(start(), NOW);
    const again = await h.service.admit(start(), NOW);

    expect(first.optionCaps).toEqual(caps);
    expect(again.optionCaps).toEqual(caps);
    expect(first.maxCostMicroUsd).toBe(3_750_000);
  });

  it('sends no caps for a job without options', async () => {
    const answer = await build().service.admit(start({ options: undefined }), NOW);

    expect(answer.outcome).toBe(Outcome.PAID);
    expect(answer).not.toHaveProperty('optionCaps');
  });
});
