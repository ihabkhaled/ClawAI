import { describe, expect, it } from 'vitest';
import {
  blendedPerMillionMicroUsd,
  hiddenModelsForPlan,
  monthlyBudgetMicroUsd,
} from '../plan-affordability.utility';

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
