import { describe, expect, it } from 'vitest';

import { PLAN_LIMIT_SEED } from '../constants/research-governance.constants';
import { ResearchSpendKind } from '../enums/research-spend-kind.enum';
import { upsertResearchPlanLimitSchema } from '../dto/research-plan-limit.dto';
import { totalsOf, unitCostOf } from '../utilities/spend-cost.utility';

const PRICES = { search: {}, platformCall: 7, pageFetch: 100, pageExtract: 10 };

describe('speech to text in the research cost ledger (ADR-251)', () => {
  it('books the seconds and the measured cost, never a unit price', () => {
    const media = {
      kind: ResearchSpendKind.MEDIA,
      units: 130,
      providerKind: null,
      costMicroUsd: 4200,
    };
    const fetch = { kind: ResearchSpendKind.FETCH, units: 1, providerKind: null };

    expect(unitCostOf(media, PRICES)).toBe(4200);
    expect(totalsOf([media, fetch], PRICES)).toEqual({
      searchCalls: 0,
      platformCalls: 0,
      pageFetches: 1,
      pageExtracts: 0,
      mediaSeconds: 130,
      costMicroUsd: 4300,
    });
  });

  it('gives a plan that pays nothing no platform-paid minutes by default', () => {
    expect(PLAN_LIMIT_SEED.find((plan) => plan.planSlug === 'free')?.monthlyMediaMinutes).toBe(0);
    expect(PLAN_LIMIT_SEED.every((plan) => plan.monthlyMediaMinutes >= 0)).toBe(true);
  });

  it('lets an admin set the minutes, and an older client leave them alone', () => {
    const base = { maxDepth: 3, monthlyDeepRuns: 0, monthlyBudgetMicroUsd: null };
    expect(upsertResearchPlanLimitSchema.parse(base).monthlyMediaMinutes).toBeUndefined();
    expect(
      upsertResearchPlanLimitSchema.parse({ ...base, monthlyMediaMinutes: 45 }).monthlyMediaMinutes,
    ).toBe(45);
    expect(
      upsertResearchPlanLimitSchema.safeParse({ ...base, monthlyMediaMinutes: -1 }).success,
    ).toBe(false);
  });
});
