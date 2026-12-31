import {
  DeepResearchAdmissionReason,
  type DeepResearchAdmissionResult,
  type DeepResearchAllowanceSnapshot,
  type DeepResearchBudgetTerms,
  DeepResearchJobSize,
  DeepResearchPricePolicyVersion,
} from '@claw/shared-types';

import { DeepResearchAdmissionBilling, PlanFeatureWindow } from '../../../generated/prisma';

import { toSafeBalanceNumber } from '../../credit/utilities/credit-bucket.utility';
import {
  DEEP_RESEARCH_BPS_PER_WHOLE as BPS_PER_WHOLE,
  DEEP_RESEARCH_CREDIT_REQUEST_PREFIX,
  DEEP_RESEARCH_MS_PER_HOUR,
  DEEP_RESEARCH_SETTLE_BATCH_PREFIX,
} from '../constants/deep-research-allowance.constants';
import {
  type DeepResearchBudgetSettings,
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
    deepResearchMaxCostMicroUsdPerJob: cap,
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
    // A cap that is not a positive whole number reads as "none set": the bounds row decides, never a guess.
    maxCostMicroUsd: Number.isSafeInteger(cap) && (cap as number) > 0 ? (cap as number) : null,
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
    maxCostMicroUsd: input.maxCostMicroUsd ?? null,
    budgetMicroUsd:
      input.budgetMicroUsd === undefined || input.budgetMicroUsd === null
        ? null
        : toSafeBalanceNumber(input.budgetMicroUsd),
    ...(input.terms === undefined ? {} : { budget: input.terms }),
    // Only a caller that named the newer rule is sent these: an older one never sees a field it does not know.
    ...(typeof input.pricePolicyVersion === 'number'
      ? { pricePolicyVersion: input.pricePolicyVersion }
      : {}),
    ...(input.eligibility === undefined ? {} : { eligibility: input.eligibility }),
    ...(input.optionCaps === undefined ? {} : { optionCaps: input.optionCaps }),
    ...(typeof input.reportRetentionDays === 'number'
      ? { reportRetentionDays: input.reportRetentionDays }
      : {}),
  };
}

export function toAllowanceSnapshot(input: {
  size: DeepResearchJobSize;
  limit: number | null;
  used: number;
  exempt: boolean;
  blockedBy: DeepResearchAdmissionReason | null;
  money: DeepResearchMoney;
  maxCostMicroUsd?: number | null;
  terms?: DeepResearchBudgetTerms;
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
    maxCostMicroUsdPerJob: input.exempt ? null : (input.maxCostMicroUsd ?? null),
    ...(input.terms === undefined ? {} : { budget: input.terms }),
  };
}

/** The monthly cap an included job must fit under (none for a plan with no monthly limit). */
export function monthCaps(
  facts: DeepResearchPlanFacts,
  monthKey: string,
): Array<{ limit: number; window: PlanFeatureWindow; where: { periodKey: string } }> {
  return facts.limit === null
    ? []
    : [{ limit: facts.limit, window: PlanFeatureWindow.MONTH, where: { periodKey: monthKey } }];
}

/** True when the budget is a whole number of micro-USD inside the registry's range (and the range is sane). */
export function budgetInRange(budget: number, terms: DeepResearchBudgetSettings): boolean {
  return (
    Number.isSafeInteger(budget) &&
    terms.minMicroUsd <= terms.maxMicroUsd &&
    budget >= terms.minMicroUsd &&
    budget <= terms.maxMicroUsd
  );
}

/**
 * What a bought budget lets the job spend on searching and reading: the budget divided by one plus the margin,
 * rounded down so the margin is never short by a micro-dollar.
 */
export function budgetSpendCap(budget: bigint, marginBps: number): number {
  return Number((budget * BPS_PER_WHOLE) / (BPS_PER_WHOLE + BigInt(marginBps)));
}

/**
 * What of a budget the user keeps paying once a job has spent `spent`: the spend plus the margin on it, rounded up
 * and never above the budget. The rest is returned. A budget job never costs the user more than it was bought for.
 */
export function budgetKeep(budget: bigint, spent: bigint, marginBps: number): bigint {
  const grown = (spent * (BPS_PER_WHOLE + BigInt(marginBps)) + BPS_PER_WHOLE - 1n) / BPS_PER_WHOLE;
  return grown < budget ? grown : budget;
}

/**
 * The picker's range: the registry's, opening on its low end. These terms reach customers, so they carry neither
 * the margin nor anything derived from a plan's per-job cap.
 */
export function toBudgetTerms(settings: DeepResearchBudgetSettings): DeepResearchBudgetTerms {
  return {
    minMicroUsd: settings.minMicroUsd,
    maxMicroUsd: settings.maxMicroUsd,
    defaultMicroUsd: settings.minMicroUsd,
  };
}

/** Resolves after `ms`. A claim waits on this while another caller decides. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** The price rule of a row or a caller: none stored or named means the older rules, which are version 1. */
export function pricePolicyOf(version: number | null | undefined): number {
  return version ?? DeepResearchPricePolicyVersion.INCLUDED_OR_BOUGHT;
}

/** How a claim that takes money is stored: a wallet claim stays WALLET through its quote and its charge. */
export function chargedBillingOf(row: {
  billing: DeepResearchAdmissionBilling;
}): DeepResearchAdmissionBilling {
  return row.billing === DeepResearchAdmissionBilling.WALLET
    ? DeepResearchAdmissionBilling.WALLET
    : DeepResearchAdmissionBilling.PAID;
}

/** The cap a wallet job was accepted with; nothing for the other kinds, whose cap follows today's settings. */
export function acceptedCapOf(row: {
  billing: DeepResearchAdmissionBilling;
  maxCostMicroUsd: bigint | null;
  reportRetentionDays: number | null;
}): { maxCostMicroUsd?: number | null; reportRetentionDays?: number | null } {
  if (row.billing !== DeepResearchAdmissionBilling.WALLET) return {};
  return {
    maxCostMicroUsd: row.maxCostMicroUsd === null ? null : Number(row.maxCostMicroUsd),
    reportRetentionDays: row.reportRetentionDays,
  };
}

/** One credit request id per attempt: a released request that is admitted again can never find the old debit. */
export function creditRequestIdFor(row: { id: string; attempt: number }): string {
  return `${DEEP_RESEARCH_CREDIT_REQUEST_PREFIX}${row.id}:${String(row.attempt)}`;
}

/** The one key the settlement of an attempt refunds its charges under, however many top-ups paid for it. */
export function settleBatchKeyFor(row: { id: string; attempt: number }): string {
  return `${DEEP_RESEARCH_SETTLE_BATCH_PREFIX}${row.id}:${String(row.attempt)}`;
}

/** What of a budget and its top-ups stays paid. A CONSUME that names no spend keeps all of it. */
export function budgetKeepOf(
  row: { budgetMarginBps: number | null },
  totalMicroUsd: bigint,
  spentMicroUsd: number | undefined,
): bigint {
  return spentMicroUsd === undefined
    ? totalMicroUsd
    : budgetKeep(totalMicroUsd, BigInt(spentMicroUsd), row.budgetMarginBps ?? 0);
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
