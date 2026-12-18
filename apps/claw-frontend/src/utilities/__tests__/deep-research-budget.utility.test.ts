import { describe, expect, it } from 'vitest';

import {
  budgetChoiceOf,
  budgetFromQuery,
  budgetTermsOf,
  clampBudget,
  feePercentText,
} from '@/utilities/deep-research-budget.utility';

const terms = {
  minMicroUsd: 1_000_000,
  maxMicroUsd: 20_000_000,
  defaultMicroUsd: 2_000_000,
  marginBps: 1060,
};

describe('budgetTermsOf', () => {
  it('reads a whole set of terms', () => {
    expect(budgetTermsOf({ ...terms })).toEqual(terms);
  });
  it.each([
    null,
    undefined,
    'x',
    {},
    { ...terms, minMicroUsd: 0 },
    { ...terms, maxMicroUsd: 1.5 },
    { ...terms, defaultMicroUsd: '2' },
    { ...terms, marginBps: undefined },
    { ...terms, minMicroUsd: 30_000_000 },
  ])('treats %j as no budget terms (an older server keeps the flat price)', (raw) => {
    expect(budgetTermsOf(raw)).toBeNull();
  });
});

describe('budgetChoiceOf', () => {
  it('offers the server range with the default as the start value', () => {
    expect(budgetChoiceOf(terms, 50_000_000)).toEqual({
      minMicroUsd: 1_000_000,
      maxMicroUsd: 20_000_000,
      initialMicroUsd: 2_000_000,
      marginBps: 1060,
    });
  });
  it('cuts the top of the range at the credit the person has', () => {
    const choice = budgetChoiceOf(terms, 3_500_000);
    expect(choice?.maxMicroUsd).toBe(3_500_000);
  });
  it('keeps the start value inside a range cut by credit', () => {
    expect(budgetChoiceOf(terms, 1_500_000)?.initialMicroUsd).toBe(1_500_000);
  });
  it('is null when the credit does not reach the smallest budget (credit 0 is the refusal)', () => {
    expect(budgetChoiceOf(terms, 0)).toBeNull();
    expect(budgetChoiceOf(terms, 999_999)).toBeNull();
  });
  it('is null without terms', () => {
    expect(budgetChoiceOf(null, 9_000_000)).toBeNull();
    expect(budgetChoiceOf(undefined, 9_000_000)).toBeNull();
  });
  it('starts at a preselected amount, clamped to the range', () => {
    expect(budgetChoiceOf(terms, 50_000_000, 5_000_000)?.initialMicroUsd).toBe(5_000_000);
    expect(budgetChoiceOf(terms, 50_000_000, 90_000_000)?.initialMicroUsd).toBe(20_000_000);
    expect(budgetChoiceOf(terms, 50_000_000, 1)?.initialMicroUsd).toBe(1_000_000);
  });
});

describe('clampBudget', () => {
  it('rounds and clamps', () => {
    const choice = budgetChoiceOf(terms, 50_000_000);
    expect(choice).not.toBeNull();
    if (choice === null) {
      return;
    }
    expect(clampBudget(choice, 2_000_000.4)).toBe(2_000_000);
    expect(clampBudget(choice, -5)).toBe(1_000_000);
    expect(clampBudget(choice, Number.MAX_SAFE_INTEGER)).toBe(20_000_000);
  });
});

describe('budgetFromQuery', () => {
  it('accepts a plain whole number only', () => {
    expect(budgetFromQuery('3000000')).toBe(3_000_000);
    expect(budgetFromQuery(null)).toBeNull();
    expect(budgetFromQuery('-1')).toBeNull();
    expect(budgetFromQuery('1.5')).toBeNull();
    expect(budgetFromQuery('abc')).toBeNull();
    expect(budgetFromQuery('99999999999')).toBeNull();
    expect(budgetFromQuery('0')).toBeNull();
  });
});

describe('feePercentText', () => {
  it('shows basis points as a percent', () => {
    expect(feePercentText(1060, 'en')).toBe('10.6%');
  });
});
