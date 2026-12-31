import {
  DeepResearchEligibilityReason,
  DeepResearchPriceLineKey,
  type DeepResearchQuote,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { DeepResearchGateKind } from '@/enums/deep-research-chat.enum';
import { buildDeepResearchGate } from '@/utilities/deep-research-chat.utility';
import { deepResearchPlanLine } from '@/utilities/deep-research-plan-line.utility';
import {
  quoteBudgetOf,
  quoteRefusalOf,
  retentionLineOf,
} from '@/utilities/deep-research-quote.utility';

const quote: DeepResearchQuote = {
  policyVersion: 2,
  options: [
    { key: DeepResearchPriceLineKey.SECOND_REVIEW, priceMicroUsd: 500_000, plannedUnits: 1 },
  ],
  limit: { minMicroUsd: 1_000_000, maxMicroUsd: 5_000_000, suggestedMicroUsd: 2_000_000 },
  creditAvailableMicroUsd: 5_000_000,
  retentionDays: 30,
};

// Included jobs are left and the count says nothing is owed: a quote must still ask.
const allowance = {
  limit: 5,
  used: 0,
  remaining: 5,
  priceMicroUsd: 1_000_000,
  creditAvailableMicroUsd: 5_000_000,
  exempt: false,
  blockedBy: null,
};

const gateFor = (quoteAnswer: unknown): ReturnType<typeof buildDeepResearchGate> =>
  buildDeepResearchGate({
    eligibleAllowance: allowance as never,
    preflight: null,
    quoteAnswer: quoteAnswer as never,
    locale: 'en',
  });

describe('a quoted Deep research start', () => {
  it('takes the range from the quote and starts at the suggestion or the wanted amount', () => {
    expect(quoteBudgetOf(quote)?.initialMicroUsd).toBe(2_000_000);
    expect(quoteBudgetOf(quote, 9_000_000)?.initialMicroUsd).toBe(5_000_000);
    expect(quoteBudgetOf({ ...quote, limit: { ...quote.limit, maxMicroUsd: 1 } })).toBeNull();
  });

  it('asks before the send even while the monthly count has jobs left', () => {
    const gate = gateFor({ quote, reason: null });

    expect(gate.kind).toBe(DeepResearchGateKind.PAID);
    expect(gate.priceMicroUsd).toBe(2_000_000);
    expect(gate.quote).toBe(quote);
  });

  it('keeps the old answer when the server quotes nothing', () => {
    expect(gateFor({ quote: null, reason: null }).kind).toBe(DeepResearchGateKind.NONE);
    expect(gateFor(null).kind).toBe(DeepResearchGateKind.NONE);
  });

  it('offers a top-up for no credit and names the refusal otherwise', () => {
    expect(gateFor({ quote: null, reason: DeepResearchEligibilityReason.NO_CREDIT }).kind).toBe(
      DeepResearchGateKind.NO_CREDIT,
    );
    expect(quoteRefusalOf(DeepResearchEligibilityReason.NOT_PAID_PLAN).noticeKey).toBe(
      'deepResearchChat.blocked.planOff',
    );
    expect(quoteRefusalOf(DeepResearchEligibilityReason.PRICING_UNAVAILABLE).noticeKey).toBe(
      'deepResearchJobs.quote.unavailable',
    );
  });

  it('says how long a report is kept, and nothing when the server did not', () => {
    expect(retentionLineOf(0)?.key).toBe('deepResearchJobs.quote.keptForever');
    expect(retentionLineOf(20)).toEqual({
      key: 'deepResearchJobs.quote.kept',
      params: { days: 20 },
    });
    expect(retentionLineOf(null)).toBeNull();
    expect(retentionLineOf(undefined)).toBeNull();
  });
});

describe('the plan card line once research is paid from credit', () => {
  const base = { jobsPerMonth: 5, overagePriceMicroUsd: 1_000_000, formatPrice: String };

  it('drops the monthly count', () => {
    expect(deepResearchPlanLine({ ...base, payAsYouGo: true, retentionDays: 15 })).toEqual({
      key: 'deepResearchPlan.line.creditKept',
      params: { days: 15 },
    });
    expect(deepResearchPlanLine({ ...base, payAsYouGo: true, retentionDays: 0 })?.key).toBe(
      'deepResearchPlan.line.creditKeptForever',
    );
    expect(deepResearchPlanLine({ ...base, payAsYouGo: false })).toBeNull();
    expect(deepResearchPlanLine(base)?.key).toBe('deepResearchPlan.line.limitedWithPrice');
  });
});
