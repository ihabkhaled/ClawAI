import { describe, expect, expectTypeOf, it } from 'vitest';

import type {
  DeepResearchAdmissionRequest,
  DeepResearchFrozenTerms,
  DeepResearchMoneyView,
  DeepResearchPause,
  DeepResearchQuote,
  DeepResearchSettleRequest,
} from '../../types';
import { DeepResearchAdmissionOutcome, DeepResearchBillingKind } from '../deep-research.enum';
import {
  DeepResearchBudgetChoice,
  DeepResearchEligibilityReason,
  DeepResearchPauseReason,
  DeepResearchPauseState,
  DeepResearchPaymentMode,
  DeepResearchPriceLineKey,
  DeepResearchPricePhase,
  DeepResearchPricePolicyVersion,
} from '../deep-research-pricing.enum';

// Wire and database words: a rename is a breaking change.
describe('Deep research price rule contracts', () => {
  it('numbers the price rules, with a row that stores none meaning the first', () => {
    expect(DeepResearchPricePolicyVersion.INCLUDED_OR_BOUGHT).toBe(1);
    expect(DeepResearchPricePolicyVersion.ACCEPTED_LIMIT).toBe(2);
  });

  it('names the payment modes, the price phases and the choice at the limit', () => {
    expect(Object.values(DeepResearchPaymentMode)).toEqual(['WALLET', 'EXEMPT']);
    expect(Object.values(DeepResearchPricePhase)).toEqual(['TRIAL', 'FINAL']);
    expect(Object.values(DeepResearchBudgetChoice)).toEqual([
      'ASK',
      'FINISH',
      'CONTINUE_TO_SECOND_LIMIT',
    ]);
  });

  it('lists the refusals in the order the server checks them', () => {
    expect(Object.values(DeepResearchEligibilityReason)).toEqual([
      'FEATURE_OFF',
      'ACCOUNT_NOT_ACTIVE',
      'EMAIL_NOT_VERIFIED',
      'ACCOUNT_TOO_NEW',
      'PLAN_UNREADABLE',
      'NOT_PAID_PLAN',
      'PRICING_UNAVAILABLE',
      'LIMIT_OUT_OF_RANGE',
      'OPTIONS_CHANGED',
      'CONSENT_REQUIRED',
      'ACTIVE_JOB_LIMIT',
      'DAILY_SPEND_LIMIT',
      'PLATFORM_LIMIT',
      'NO_CREDIT',
    ]);
  });

  it('names the priced lines and the pauses', () => {
    expect(Object.values(DeepResearchPriceLineKey)).toEqual([
      'BASE',
      'AUDIOVISUAL_VIDEO',
      'EXTRA_LANGUAGES',
      'EXHAUSTIVE_SEARCH',
      'SECOND_REVIEW',
    ]);
    expect(Object.values(DeepResearchPauseState)).toEqual([
      'PAUSED_BUDGET',
      'EXTENDING',
      'PAUSED_OWNER',
      'WAITING_REMOTE',
    ]);
    expect(Object.values(DeepResearchPauseReason)).toEqual([
      'BUDGET_REACHED',
      'OWNER',
      'CONSENT',
      'PROVIDER_OUTAGE',
      'BUSY',
    ]);
  });

  // Today's images parse these enums and store the billing word, so the new rule adds nothing to them here.
  it('leaves the words today images parse unchanged', () => {
    expect(Object.values(DeepResearchAdmissionOutcome)).not.toContain('WALLET');
    expect(Object.values(DeepResearchBillingKind)).not.toContain('WALLET');
  });
});

// Checked by `tsc` (typecheck includes specs), not at run time.
describe('Deep research price rule shapes', () => {
  it('carries no margin and no vendor cost in any shape', () => {
    expectTypeOf<DeepResearchFrozenTerms>().not.toHaveProperty('grossMarginBps');
    expectTypeOf<DeepResearchFrozenTerms>().not.toHaveProperty('marginBps');
    expectTypeOf<DeepResearchQuote>().not.toHaveProperty('marginBps');
    expectTypeOf<DeepResearchQuote>().not.toHaveProperty('maxCostMicroUsd');
    expectTypeOf<DeepResearchMoneyView>().not.toHaveProperty('costMicroUsd');
    expectTypeOf<DeepResearchMoneyView>().not.toHaveProperty('maxCostMicroUsd');
  });

  it('keeps a frozen version readable when this build does not know it', () => {
    expectTypeOf<DeepResearchFrozenTerms['policyVersion']>().toEqualTypeOf<number>();
    expectTypeOf<DeepResearchPause['deadlineAt']>().toEqualTypeOf<string | null>();
  });

  it('asks nothing new of the requests today services send', () => {
    expectTypeOf<{
      userId: string;
      requestId: string;
      confirmedPaid: boolean;
    }>().toExtend<DeepResearchAdmissionRequest>();
    expectTypeOf<{
      userId: string;
      requestId: string;
      settlement: DeepResearchSettleRequest['settlement'];
    }>().toExtend<DeepResearchSettleRequest>();
  });
});
