// The three questions of the second price policy, asked in order. Nothing calls them yet.
import { DeepResearchJobSize } from '@claw/shared-types';

import {
  DeepResearchPaymentMode as Mode,
  DeepResearchStartRefusal as Refusal,
} from '../enums/deep-research-start-policy.enum';
import {
  type DeepResearchPaymentInput,
  type DeepResearchSafetyInput,
  type DeepResearchStartPlan,
  type DeepResearchStartSubject,
} from '../types/deep-research-start-policy.types';
import { toDeepResearchPlanFacts } from '../utilities/deep-research-decision.utility';
import { toDeepResearchPriceTerms } from '../utilities/deep-research-price-policy.utility';
import {
  paymentModeOf,
  safetyLimitRefusal,
  startEligibility,
} from '../utilities/deep-research-start-policy.utility';

const DOLLAR = 1_000_000n;
const TERMS = toDeepResearchPriceTerms({
  grossMarginBps: 2500,
  optionFullPriceBps: 5000,
  optionGoodResultBps: 3000,
});
const USER: DeepResearchStartSubject = { isAdmin: false, accountActive: true, emailVerified: true };
const ADMIN: DeepResearchStartSubject = { ...USER, isAdmin: true };
const PAID: DeepResearchStartPlan = {
  isDefault: false,
  isTrial: false,
  deepResearchStartAllowed: true,
};

function payment(input: Partial<DeepResearchPaymentInput> = {}): DeepResearchPaymentInput {
  return {
    isAdmin: false,
    terms: TERMS,
    budgetMicroUsd: 2_000_000,
    range: { minMicroUsd: 1_000_000, maxMicroUsd: 20_000_000 },
    ...input,
  };
}

function safety(input: Partial<DeepResearchSafetyInput> = {}): DeepResearchSafetyInput {
  return {
    payment: { mode: Mode.WALLET, budgetMicroUsd: 2n * DOLLAR },
    chargedTodayMicroUsd: 0n,
    dailyChargeCapMicroUsd: 50n * DOLLAR,
    creditAvailableMicroUsd: 100n * DOLLAR,
    ...input,
  };
}

/** The first refusal of the three questions, or null when the job may start. */
function decide(
  subject: DeepResearchStartSubject,
  plan: DeepResearchStartPlan | null,
  creditAvailableMicroUsd: bigint,
): Refusal | null {
  const eligibility = startEligibility(subject, plan);
  if (eligibility !== null) return eligibility;
  const paid = paymentModeOf(payment({ isAdmin: subject.isAdmin }));
  return paid.payment === null
    ? paid.refusal
    : safetyLimitRefusal(safety({ payment: paid.payment, creditAvailableMicroUsd }));
}

describe('who may start, by account (DR-107)', () => {
  it.each<[string, DeepResearchStartSubject, DeepResearchStartPlan | null, bigint, Refusal | null]>(
    [
      ['Free with credit', USER, { ...PAID, isDefault: true }, 100n, Refusal.PLAN_NOT_ALLOWED],
      ['a trial with credit', USER, { ...PAID, isTrial: true }, 100n, Refusal.PLAN_NOT_ALLOWED],
      ['a paid plan with no credit', USER, PAID, 0n, Refusal.NOT_ENOUGH_CREDIT],
      ['a paid plan with credit', USER, PAID, 2n, null],
      [
        'a paid plan switched off, with credit',
        USER,
        { ...PAID, deepResearchStartAllowed: false },
        100n,
        Refusal.PLAN_NOT_ALLOWED,
      ],
      [
        'a custom plan nobody has decided about',
        USER,
        { ...PAID, deepResearchStartAllowed: null },
        100n,
        Refusal.PLAN_UNREADABLE,
      ],
      ['no plan at all', USER, null, 100n, Refusal.PLAN_UNREADABLE],
      ['an administrator with no plan and no credit', ADMIN, null, 0n, null],
    ],
  )('%s', (_name, subject, plan, dollars, expected) => {
    expect(decide(subject, plan, dollars * DOLLAR)).toBe(expected);
  });

  it('lets a paid plan with 0 included jobs start, which the first policy reads as switched off', () => {
    // An admin-granted plan is the same row: how the plan was given is not asked.
    const row = {
      ...PAID,
      id: 'custom',
      deepResearchJobsPerMonth: 0,
      deepResearchJobSize: DeepResearchJobSize.STANDARD,
    };

    expect(toDeepResearchPlanFacts(row, null)?.limit).toBe(0);
    expect(decide(USER, row, 100n * DOLLAR)).toBeNull();
  });

  it('checks the account before the plan', () => {
    const free = { ...PAID, isDefault: true };

    expect(startEligibility({ ...USER, accountActive: false }, PAID)).toBe(
      Refusal.ACCOUNT_NOT_ACTIVE,
    );
    expect(startEligibility({ ...ADMIN, accountActive: false }, PAID)).toBe(
      Refusal.ACCOUNT_NOT_ACTIVE,
    );
    expect(startEligibility({ ...USER, emailVerified: false }, free)).toBe(
      Refusal.EMAIL_NOT_VERIFIED,
    );
    expect(startEligibility({ ...ADMIN, emailVerified: false }, null)).toBeNull();
  });
});

describe('how it is paid', () => {
  it('takes a confirmed budget from credit', () => {
    expect(paymentModeOf(payment())).toEqual({
      payment: { mode: Mode.WALLET, budgetMicroUsd: 2n * DOLLAR },
      refusal: null,
    });
  });

  it('exempts an administrator even when the price policy is not set', () => {
    expect(paymentModeOf(payment({ isAdmin: true, terms: null }))).toEqual({
      payment: { mode: Mode.EXEMPT },
      refusal: null,
    });
  });

  it('refuses while the price policy is not set, and asks when no budget was confirmed', () => {
    expect(paymentModeOf(payment({ terms: null }))).toEqual({
      payment: null,
      refusal: Refusal.PRICE_POLICY_NOT_SET,
    });
    expect(paymentModeOf(payment({ budgetMicroUsd: undefined }))).toEqual({
      payment: null,
      refusal: Refusal.BUDGET_NEEDED,
    });
  });

  it.each([999_999, 20_000_001, 1_500_000.5, 0, -2_000_000, Number.NaN, Infinity])(
    'refuses the budget %s',
    (budgetMicroUsd) => {
      expect(paymentModeOf(payment({ budgetMicroUsd })).refusal).toBe(Refusal.BUDGET_OUT_OF_RANGE);
    },
  );

  it('accepts both ends of the range, and nothing when the range is crossed', () => {
    const crossed = { minMicroUsd: 3_000_000, maxMicroUsd: 1_000_000 };

    expect(paymentModeOf(payment({ budgetMicroUsd: 1_000_000 })).refusal).toBeNull();
    expect(paymentModeOf(payment({ budgetMicroUsd: 20_000_000 })).refusal).toBeNull();
    expect(paymentModeOf(payment({ range: crossed })).refusal).toBe(Refusal.BUDGET_OUT_OF_RANGE);
  });
});

describe('money limits of one start', () => {
  it('allows exactly the daily limit and exactly the credit, and one micro-dollar less of either refuses', () => {
    const budget = 2n * DOLLAR;

    expect(safetyLimitRefusal(safety({ creditAvailableMicroUsd: budget }))).toBeNull();
    expect(safetyLimitRefusal(safety({ creditAvailableMicroUsd: budget - 1n }))).toBe(
      Refusal.NOT_ENOUGH_CREDIT,
    );
    expect(safetyLimitRefusal(safety({ chargedTodayMicroUsd: 48n * DOLLAR }))).toBeNull();
    expect(safetyLimitRefusal(safety({ chargedTodayMicroUsd: 48n * DOLLAR + 1n }))).toBe(
      Refusal.DAILY_CHARGE_LIMIT,
    );
  });

  it('names the daily limit first, and a limit of 0 stops every paid start', () => {
    const none = { dailyChargeCapMicroUsd: 0n, creditAvailableMicroUsd: 0n };

    expect(safetyLimitRefusal(safety(none))).toBe(Refusal.DAILY_CHARGE_LIMIT);
    expect(safetyLimitRefusal(safety({ ...none, payment: { mode: Mode.EXEMPT } }))).toBeNull();
  });
});
