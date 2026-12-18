import {
  DeepResearchAdmissionReason,
  type DeepResearchAdmissionResult,
  type DeepResearchAllowanceSnapshot,
  DeepResearchJobSize,
} from '@claw/shared-types';

import { toSafeBalanceNumber } from '../../credit/utilities/credit-bucket.utility';
import {
  DEEP_RESEARCH_CREDIT_REQUEST_PREFIX,
  DEEP_RESEARCH_MS_PER_HOUR,
} from '../constants/deep-research-allowance.constants';
import {
  type DeepResearchMoney,
  type DeepResearchPlanFacts,
  type DeepResearchPlanRow,
  type DeepResearchResultInput,
  type DeepResearchSubject,
} from '../types/deep-research-allowance.types';

function isJobSize(value: unknown): value is DeepResearchJobSize {
  return Object.values<unknown>(DeepResearchJobSize).includes(value);
}

/**
 * The plan numbers to apply, or null when they cannot be read (a missing column, a negative or
 * fractional count, an unknown size): the caller refuses with PLAN_UNREADABLE, never guesses.
 * A trial plan lends nothing: its holder gets the numbers of the default (Free) plan.
 */
export function toDeepResearchPlanFacts(
  effective: DeepResearchPlanRow,
  freePlan: DeepResearchPlanRow | null,
): DeepResearchPlanFacts | null {
  const source = effective.isTrial ? freePlan : effective;
  if (source === null) return null;
  const {
    deepResearchJobsPerMonth: limit,
    deepResearchJobSize: size,
    deepResearchOveragePriceMicroUsd: price,
  } = source;
  if (limit === undefined || size === undefined || !isJobSize(size)) return null;
  if (limit !== null && (!Number.isInteger(limit) || limit < 0)) return null;
  // A price that is not a positive whole number reads as "none set": the global price applies, never a guess.
  const ownPrice =
    Number.isInteger(price) && (price as number) > 0 ? BigInt(price as number) : null;
  return {
    planId: source.id,
    limit,
    size,
    priceMicroUsd: ownPrice,
    appliesFreeGuards: source.isDefault || effective.isTrial,
  };
}

/** Plan switched off, then the Free guards. Null = the account may go on to the count. */
export function gateRefusal(
  subject: DeepResearchSubject,
  facts: DeepResearchPlanFacts,
  now: Date,
  minAccountAgeHours: number,
): DeepResearchAdmissionReason | null {
  if (facts.limit === 0) return DeepResearchAdmissionReason.PLAN_OFF;
  if (!facts.appliesFreeGuards) return null;
  if (!subject.emailVerified) return DeepResearchAdmissionReason.EMAIL_NOT_VERIFIED;
  const ageMs = now.getTime() - subject.accountCreatedAt.getTime();
  return ageMs < minAccountAgeHours * DEEP_RESEARCH_MS_PER_HOUR
    ? DeepResearchAdmissionReason.ACCOUNT_TOO_NEW
    : null;
}

export function toAdmissionResult(input: DeepResearchResultInput): DeepResearchAdmissionResult {
  return {
    outcome: input.outcome,
    reason: input.reason,
    size: input.size,
    priceMicroUsd: toSafeBalanceNumber(input.money.priceMicroUsd),
    limit: input.limit,
    used: input.used,
    remaining: input.limit === null ? null : Math.max(0, input.limit - input.used),
    creditAvailableMicroUsd: toSafeBalanceNumber(input.money.creditAvailableMicroUsd),
  };
}

export function toAllowanceSnapshot(input: {
  size: DeepResearchJobSize;
  limit: number | null;
  used: number;
  exempt: boolean;
  blockedBy: DeepResearchAdmissionReason | null;
  money: DeepResearchMoney;
}): DeepResearchAllowanceSnapshot {
  return {
    size: input.size,
    limit: input.exempt ? null : input.limit,
    used: input.used,
    remaining: input.exempt || input.limit === null ? null : Math.max(0, input.limit - input.used),
    priceMicroUsd: toSafeBalanceNumber(input.money.priceMicroUsd),
    creditAvailableMicroUsd: toSafeBalanceNumber(input.money.creditAvailableMicroUsd),
    exempt: input.exempt,
    blockedBy: input.blockedBy,
  };
}

/** Resolves after `ms`. A claim waits on this while another caller decides. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** One credit request id per attempt: a released request that is admitted again can never find the old debit. */
export function creditRequestIdFor(row: { id: string; attempt: number }): string {
  return `${DEEP_RESEARCH_CREDIT_REQUEST_PREFIX}${row.id}:${String(row.attempt)}`;
}

/** The usage-record key of an attempt: the request id itself for the first, a new key for each retry. */
export function featureRequestIdFor(requestId: string, attempt: number): string {
  return attempt === 0 ? requestId : `${requestId}#${String(attempt)}`;
}

/** True for a database unique-key refusal (Prisma P2002). Read by shape: the generated client can exist twice. */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002'
  );
}
