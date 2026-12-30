import { describe, expect, it } from 'vitest';

import type { PackedPlan } from '../../types/deep-research.types';
import type { ReportBudgetInput } from '../../types/deep-research-report-funding.types';
import { promptTokenCeiling, reportBudgetOf } from '../deep-research-report-budget.utility';

const plan = (question: string, sources: number[], tokens: number): PackedPlan => ({
  title: question,
  question,
  packed: { fenced: 'x'.repeat(tokens), included: sources, leftOut: [] },
});

/** Three sub-questions; the first has a further pass over its other source. */
const sections = (share: number): PackedPlan[] => [
  plan('Q1', [1], 4000 * share),
  plan('Q1', [4], 4000 * share),
  plan('Q2', [2], 4000 * share),
  plan('Q3', [3], 4000 * share),
];

const input = (over: Partial<ReportBudgetInput> = {}): ReportBudgetInput => ({
  reserveMicroUsd: 1_000_000,
  rate: { inputPerMillionMicroUsd: 1_000_000, outputPerMillionMicroUsd: 5_000_000 },
  sectionsFor: sections,
  sectionPromptTokens: ({ packed }) => packed.fenced.length + 500,
  closingPromptTokens: 500,
  maxOutputTokens: 4000,
  neededOutputFor: () => 2000,
  ...over,
});

/** The most the planned report can cost, call by call. */
const dearest = (given: ReportBudgetInput, plans: readonly PackedPlan[], output: number): number =>
  plans.reduce((sum, one) => sum + given.sectionPromptTokens(one) + output * 5, 0) +
  3 * (given.closingPromptTokens + plans.length * output * 1.5 + output * 5);

describe('the length a report can have for the money left', () => {
  it('keeps every section at full length when the money covers it, or when there is no limit', () => {
    for (const reserveMicroUsd of [1_000_000, null]) {
      const budget = reportBudgetOf(input({ reserveMicroUsd }));
      expect(budget).toMatchObject({
        full: true,
        leftOut: 0,
        unreadSources: 0,
        outputTokens: 4000,
      });
      expect(budget?.plans).toHaveLength(4);
    }
  });

  it.each([150_000, 90_000, 60_000, 45_000, 30_000, 20_000])(
    'never plans more than %d micro-USD, and shortens before it drops a sub-question',
    (reserveMicroUsd) => {
      const given = input({ reserveMicroUsd });
      const budget = reportBudgetOf(given);
      expect(budget).not.toBeNull();
      if (budget === null) return;
      expect(budget.outputTokens).toBeGreaterThanOrEqual(400);
      expect(dearest(given, budget.plans, budget.outputTokens)).toBeLessThanOrEqual(
        reserveMicroUsd,
      );
    },
  );

  it('answers every sub-question from fewer sources before it leaves one out', () => {
    const budget = reportBudgetOf(input({ reserveMicroUsd: 32_000 }));
    expect(budget).toMatchObject({ full: false, leftOut: 0, unreadSources: 1 });
    expect(budget?.plans.map(({ question }) => question)).toEqual(['Q1', 'Q2', 'Q3']);
  });

  it('says how many sub-questions were left out, and gives null when nothing useful fits', () => {
    expect(reportBudgetOf(input({ reserveMicroUsd: 14_000 }))).toMatchObject({ leftOut: 2 });
    expect(reportBudgetOf(input({ reserveMicroUsd: 5_000 }))).toBeNull();
    expect(reportBudgetOf(input({ reserveMicroUsd: 0 }))).toBeNull();
  });

  it('plans the closing parts alone when every section is written', () => {
    const budget = reportBudgetOf(input({ sectionsFor: () => [], reserveMicroUsd: 20_000 }));
    expect(budget?.plans).toEqual([]);
    expect(budget?.outputTokens).toBeGreaterThanOrEqual(400);
  });

  it('takes a model that costs nothing at its full length', () => {
    const rate = { inputPerMillionMicroUsd: 0, outputPerMillionMicroUsd: 0 };
    expect(reportBudgetOf(input({ rate, reserveMicroUsd: 100 }))).toMatchObject({ full: true });
  });
});

describe('the tokens a prompt is held at', () => {
  it('counts Latin text by three characters and any other script by one', () => {
    expect(promptTokenCeiling('')).toBe(0);
    expect(promptTokenCeiling('a'.repeat(301))).toBe(101);
    expect(promptTokenCeiling('研究报告')).toBe(4);
    expect(promptTokenCeiling('abc研')).toBe(2);
  });
});
