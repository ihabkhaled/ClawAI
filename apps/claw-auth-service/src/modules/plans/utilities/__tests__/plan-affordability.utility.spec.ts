import { describe, expect, it } from 'vitest';
import {
  blendedPerMillionMicroUsd,
  creditUnlockedModels,
  hiddenModelsForPlan,
  isModelHidden,
  isUndecidedWithoutPrices,
  modelKeysOf,
  monthlyBudgetMicroUsd,
} from '../plan-affordability.utility';
import { affordabilityOverridesSchema } from '../../dto/plan-affordability.dto';
import { parseModelTokenPrices } from '../../dto/model-token-price.dto';

const rule = { tokens: 1_000_000, inputShareBps: 7_500, periodDays: 30 };
// Blended: cheap $1 per million, dear $30 per million.
const cheap = {
  provider: 'openai',
  model: 'cheap',
  costClass: 'CHEAP',
  inputPerMillionMicroUsd: 500_000,
  outputPerMillionMicroUsd: 2_500_000,
};
const dear = {
  provider: 'OPENAI',
  model: 'dear',
  costClass: 'ULTRA',
  inputPerMillionMicroUsd: 20_000_000,
  outputPerMillionMicroUsd: 60_000_000,
};
const plan = (budget: number | null, extra = {}) => ({
  monthlyBudgetMicroUsd: budget,
  boughtCreditMicroUsd: 0,
  allowedCostClasses: null as string[] | null,
  isTopPlan: false,
  show: [] as string[],
  hide: [] as string[],
  ...extra,
});
const names = (budget: number | null, extra = {}, overrides = {}) =>
  hiddenModelsForPlan(plan(budget, extra), [cheap, dear], { ...rule, ...overrides }).map(
    (entry) => entry.model,
  );

describe('plan affordability rule', () => {
  it('blends the input and output price by the mix', () => {
    expect(blendedPerMillionMicroUsd(cheap, 7_500)).toBe(1_000_000);
    expect(blendedPerMillionMicroUsd(dear, 7_500)).toBe(30_000_000);
  });

  it('reads the credit from the price, and the cost ceiling for a plan with none', () => {
    expect(monthlyBudgetMicroUsd(1500, 4000, null)).toBe(6_000_000);
    expect(monthlyBudgetMicroUsd(0, 4000, 500_000n)).toBe(500_000);
    expect(monthlyBudgetMicroUsd(0, 4000, null)).toBeNull();
  });

  it('follows the price both ways across the line', () => {
    expect(hiddenModelsForPlan(plan(6_000_000), [dear], rule)).toEqual([
      { provider: 'OPENAI', model: 'dear', costClass: 'ULTRA', affordableTokens: 200_000 },
    ]);
    expect(names(30_000_000)).toEqual([]);
    expect(names(29_999_999)).toEqual(['dear']);
    expect(names(500_000)).toEqual(['cheap', 'dear']);
  });

  it('follows a model price change, a change of N and of the period', () => {
    const cheaper = { ...dear, inputPerMillionMicroUsd: 0, outputPerMillionMicroUsd: 4_000_000 };
    expect(hiddenModelsForPlan(plan(6_000_000), [cheaper], rule)).toEqual([]);
    expect(names(6_000_000, {}, { tokens: 200_000 })).toEqual([]);
    expect(names(6_000_000, {}, { periodDays: 150 })).toEqual([]);
  });

  it('keeps every model on the top plan and on a plan with no limit', () => {
    expect(names(1, { isTopPlan: true })).toEqual([]);
    expect(names(null)).toEqual([]);
  });

  it('lets an administrator force a model or a class both ways, the model first', () => {
    expect(names(1, { show: ['ULTRA', 'OPENAI/cheap'] })).toEqual([]);
    expect(names(null, { hide: ['ULTRA'] })).toEqual(['dear']);
    expect(names(null, { hide: ['ULTRA'], show: ['OPENAI/dear'] })).toEqual([]);
    expect(names(1, { isTopPlan: true, hide: ['OPENAI/cheap'] })).toEqual(['cheap']);
    expect(names(null, { hide: ['OPENAI/dear'], show: ['ULTRA'] })).toEqual(['dear']);
  });
});

describe('plan affordability security fixes', () => {
  it('hides a model forced off by name even with no price row', () => {
    expect(
      hiddenModelsForPlan(plan(null, { hide: ['IMAGE_GEMINI/pic', 'ULTRA'] }), [], rule),
    ).toEqual([{ provider: 'GEMINI', model: 'pic', costClass: '', affordableTokens: null }]);
  });

  it('hides a model under its price connector and every media adapter of it', () => {
    const keys = modelKeysOf([{ provider: 'GEMINI', model: 'pic' }]);
    expect(keys).toEqual(expect.arrayContaining(['GEMINI/pic', 'IMAGE_GEMINI/pic']));
  });

  it('refuses an override that is neither a cost class nor PROVIDER/model, and normalises the rest', () => {
    for (const bad of ['ultra', 'dear', 'OPENAI/', '/dear']) {
      expect(affordabilityOverridesSchema.safeParse({ show: [], hide: [bad] }).success).toBe(false);
    }
    expect(
      affordabilityOverridesSchema.parse({ show: ['ULTRA'], hide: ['gemini/models/Pic'] }),
    ).toEqual({ show: ['ULTRA'], hide: ['GEMINI/pic'] });
  });

  it('drops a row that names no model, and reads no usable price as no list', () => {
    expect(parseModelTokenPrices([cheap, { provider: 'x' }])).toEqual([cheap]);
    expect(parseModelTokenPrices([])).toBeNull();
    expect(parseModelTokenPrices([{ ...cheap, inputPerMillionMicroUsd: 'x' }])).toBeNull();
    expect(parseModelTokenPrices([{ provider: 'x' }])).toBeNull();
    expect(parseModelTokenPrices('nope')).toBeNull();
  });
});

describe('credit the user bought (ADR-350 amendment)', () => {
  // Astra: $8 in, $40 out, so $16 per million at 75/25. Starter's credit is $2.80 a month.
  const astra = {
    provider: 'OPENAI',
    model: 'astra',
    costClass: 'ULTRA',
    inputPerMillionMicroUsd: 8_000_000,
    outputPerMillionMicroUsd: 40_000_000,
  };
  const hidden = (bought: number, extra = {}, overrides = {}) =>
    hiddenModelsForPlan(plan(2_800_000, { boughtCreditMicroUsd: bought, ...extra }), [astra], {
      ...rule,
      ...overrides,
    }).map((entry) => entry.affordableTokens);

  it('shows the model from the exact cent the two credits together reach the line, and hides it below', () => {
    expect(hidden(0)).toEqual([175_000]);
    expect(hidden(13_199_999)).toEqual([999_999]);
    expect(hidden(13_200_000)).toEqual([]);
    expect(hidden(40_000_000)).toEqual([]);
  });

  it('never scales bought credit by the period and never counts a negative balance', () => {
    expect(hidden(13_200_000, {}, { periodDays: 60 })).toEqual([]);
    expect(hidden(13_200_000, {}, { periodDays: 15 })).toEqual([912_500]);
    expect(hidden(-5_000_000)).toEqual([175_000]);
  });

  it('keeps a model or class an administrator forced off hidden, whatever was bought', () => {
    expect(hidden(1_000_000_000, { hide: ['OPENAI/astra'] })).toEqual([null]);
    expect(hidden(1_000_000_000, { hide: ['ULTRA'] })).toEqual([null]);
  });

  it('hides a model whose price cannot be read, except where no budget applies', () => {
    const [, broken] =
      parseModelTokenPrices([cheap, { ...astra, outputPerMillionMicroUsd: -1 }]) ?? [];
    expect(broken?.outputPerMillionMicroUsd).toBeNull();
    const rows = broken === undefined ? [] : [broken];
    const facts = plan(2_800_000, { boughtCreditMicroUsd: 1_000_000_000 });
    expect(hiddenModelsForPlan(facts, rows, rule)).toHaveLength(1);
    expect(hiddenModelsForPlan({ ...facts, isTopPlan: true }, rows, rule)).toEqual([]);
  });

  it('opens a model outside the cost classes only while bought credit pays for it', () => {
    const opened = (bought: number, extra = {}) =>
      creditUnlockedModels(
        plan(2_800_000, {
          boughtCreditMicroUsd: bought,
          allowedCostClasses: ['CHEAP', 'STANDARD'],
          ...extra,
        }),
        [cheap, astra],
        rule,
      ).map((entry) => entry.model);
    expect(opened(0)).toEqual([]);
    // The bought credit alone must buy the tokens: the plan's own credit does not help it over the line.
    expect(opened(13_200_000)).toEqual([]);
    expect(opened(15_999_999)).toEqual([]);
    expect(opened(16_000_000)).toEqual(['astra']);
    // A plan whose own credit covers the model still needs more than a tiny top-up.
    expect(opened(1, { monthlyBudgetMicroUsd: 1_000_000_000 })).toEqual([]);
    // An administrator's choices hold: a forced-off model or class, an allow-list, a deny-all plan.
    expect(opened(10 ** 12, { hide: ['OPENAI/astra'] })).toEqual([]);
    expect(opened(10 ** 12, { hide: ['ULTRA'] })).toEqual([]);
    expect(opened(10 ** 12, { allowedCostClasses: null })).toEqual([]);
    // No plan amount at all: only what was bought counts.
    expect(opened(15_999_999, { monthlyBudgetMicroUsd: null })).toEqual([]);
    expect(opened(16_000_000, { monthlyBudgetMicroUsd: null })).toEqual(['astra']);
  });

  it('knows when the price list decides nothing, and reads the hide-everything key', () => {
    expect(isUndecidedWithoutPrices(plan(1))).toBe(true);
    expect(isUndecidedWithoutPrices(plan(null))).toBe(false);
    expect(isUndecidedWithoutPrices(plan(1, { isTopPlan: true }))).toBe(false);
    expect(isUndecidedWithoutPrices(plan(null, { hide: ['ULTRA'] }))).toBe(true);
    expect(isUndecidedWithoutPrices(plan(null, { hide: ['OPENAI/astra'] }))).toBe(false);
    expect(isModelHidden(['*'], 'x', 'y')).toBe(true);
    expect(isModelHidden(['OPENAI/astra'], 'openai', 'models/Astra')).toBe(true);
    expect(isModelHidden(undefined, 'x', 'y')).toBe(false);
  });
});
