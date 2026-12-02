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

  it('seeds the owner-chosen minutes, Free included so a free user can try it (2026-12-02)', () => {
    const minutes = Object.fromEntries(
      PLAN_LIMIT_SEED.map((plan) => [plan.planSlug, plan.monthlyMediaMinutes]),
    );
    expect(minutes).toEqual({ free: 20, starter: 30, plus: 50, pro: 80, team: 110, scale: 140 });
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
