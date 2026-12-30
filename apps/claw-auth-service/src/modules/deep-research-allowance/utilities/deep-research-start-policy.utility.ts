import {
  DeepResearchPaymentMode,
  DeepResearchStartRefusal,
} from '../enums/deep-research-start-policy.enum';
import {
  type DeepResearchPaymentDecision,
  type DeepResearchPaymentInput,
  type DeepResearchSafetyInput,
  type DeepResearchStartPlan,
  type DeepResearchStartSubject,
} from '../types/deep-research-start-policy.types';

/**
 * Question 1: may this person start a job at all? null = yes. Credit and the monthly included count are not
 * asked here, so a paid plan with 0 included jobs may start and a Free or trial account with credit may not.
 */
export function startEligibility(
  subject: DeepResearchStartSubject,
  plan: DeepResearchStartPlan | null,
): DeepResearchStartRefusal | null {
  if (!subject.accountActive) return DeepResearchStartRefusal.ACCOUNT_NOT_ACTIVE;
  if (subject.isAdmin) return null;
  if (!subject.emailVerified) return DeepResearchStartRefusal.EMAIL_NOT_VERIFIED;
  if (plan === null) return DeepResearchStartRefusal.PLAN_UNREADABLE;
  // The plan switch can never open Free or a trial.
  if (plan.isDefault || plan.isTrial) return DeepResearchStartRefusal.PLAN_NOT_ALLOWED;
  if (typeof plan.deepResearchStartAllowed !== 'boolean') {
    return DeepResearchStartRefusal.PLAN_UNREADABLE;
  }
  return plan.deepResearchStartAllowed ? null : DeepResearchStartRefusal.PLAN_NOT_ALLOWED;
}

function isBudgetInRange(
  budgetMicroUsd: number,
  range: DeepResearchPaymentInput['range'],
): boolean {
  return (
    Number.isSafeInteger(budgetMicroUsd) &&
    budgetMicroUsd > 0 &&
    budgetMicroUsd >= range.minMicroUsd &&
    budgetMicroUsd <= range.maxMicroUsd
  );
}

/**
 * A second limit is a top-up accepted in advance, so the rules of a top-up hold for it at the start: the whole budget
 * stays within the largest one, and the part it adds is not below the smallest top-up.
 */
export function isSecondLimitInRange(
  ask: { budgetMicroUsd?: number; secondLimitMicroUsd?: number },
  range: DeepResearchPaymentInput['range'],
  minTopUpMicroUsd: bigint,
): boolean {
  const { budgetMicroUsd = 0, secondLimitMicroUsd } = ask;
  return (
    secondLimitMicroUsd === undefined ||
    (isBudgetInRange(secondLimitMicroUsd, range) &&
      BigInt(secondLimitMicroUsd) - BigInt(budgetMicroUsd) >= minTopUpMicroUsd)
  );
}

/** Question 2: how is it paid? An administrator is not charged; everyone else pays a confirmed budget from credit. */
export function paymentModeOf(input: DeepResearchPaymentInput): DeepResearchPaymentDecision {
  if (input.isAdmin) return { payment: { mode: DeepResearchPaymentMode.EXEMPT }, refusal: null };
  if (input.terms === null) {
    return { payment: null, refusal: DeepResearchStartRefusal.PRICE_POLICY_NOT_SET };
  }
  if (input.budgetMicroUsd === undefined) {
    return { payment: null, refusal: DeepResearchStartRefusal.BUDGET_NEEDED };
  }
  if (!isBudgetInRange(input.budgetMicroUsd, input.range)) {
    return { payment: null, refusal: DeepResearchStartRefusal.BUDGET_OUT_OF_RANGE };
  }
  return {
    payment: {
      mode: DeepResearchPaymentMode.WALLET,
      budgetMicroUsd: BigInt(input.budgetMicroUsd),
    },
    refusal: null,
  };
}

/**
 * Question 3: does a money limit stop this one start? null = no. The user's daily limit first, then the credit,
 * which must cover the whole budget. This is a read: the charge itself decides a race between two starts.
 */
export function safetyLimitRefusal(
  input: DeepResearchSafetyInput,
): DeepResearchStartRefusal | null {
  if (input.payment.mode === DeepResearchPaymentMode.EXEMPT) return null;
  const { budgetMicroUsd } = input.payment;
  if (input.chargedTodayMicroUsd + budgetMicroUsd > input.dailyChargeCapMicroUsd) {
    return DeepResearchStartRefusal.DAILY_CHARGE_LIMIT;
  }
  return input.creditAvailableMicroUsd < budgetMicroUsd
    ? DeepResearchStartRefusal.NOT_ENOUGH_CREDIT
    : null;
}
