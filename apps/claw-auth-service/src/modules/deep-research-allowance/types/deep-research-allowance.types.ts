import {
  type DeepResearchAdmissionOutcome,
  type DeepResearchAdmissionReason,
  type DeepResearchBudgetTerms,
  type DeepResearchEligibilityReason,
  type DeepResearchJobSize,
  type DeepResearchOptionCap,
  type DeepResearchSettlement,
} from '@claw/shared-types';

import {
  type DeepResearchAdmission,
  type DeepResearchAdmissionBilling,
  type DeepResearchAdmissionState,
  type DeepResearchBudgetExtension,
} from '../../../generated/prisma';
import { type DeepResearchStartPlan } from './deep-research-start-policy.types';

/** What the plan says about Deep research, already validated. `limit: null` = no cap, `0` = off. */
export type DeepResearchPlanFacts = {
  planId: string;
  limit: number | null;
  size: DeepResearchJobSize;
  /** The plan's own price for a job above the count, micro-USD; null = the global price. */
  priceMicroUsd: bigint | null;
  /** The most one included job may spend, micro-USD; null = the plan sets none (ADR-311). */
  maxCostMicroUsd: number | null;
  /** True when the numbers are Free's: a Free account, or a trial standing in for a paid plan. */
  appliesFreeGuards: boolean;
};

/** Who is asking, reduced to what the decision needs. */
export type DeepResearchSubject = {
  userId: string;
  isAdmin: boolean;
  accountActive: boolean;
  emailVerified: boolean;
  accountCreatedAt: Date;
};

/** A refusal before anything is held. */
export type DeepResearchGateRefusal = { reason: DeepResearchAdmissionReason };

export type DeepResearchAdmissionRow = DeepResearchAdmission;

/** One top-up of an admission, as the settlement reads it. */
export type DeepResearchTopUp = Pick<
  DeepResearchBudgetExtension,
  'id' | 'admissionId' | 'attempt' | 'state' | 'addMicroUsd' | 'creditRequestId' | 'createdAt'
>;

/** Every charge a job paid with, and whether a top-up is still being decided or returned. */
export type DeepResearchCharges = {
  creditRequestIds: string[];
  toppedUpMicroUsd: bigint;
  undecided: boolean;
};

/** The answer to a settle call. `applied` is false when the job was already settled the other way. */
export type DeepResearchSettleResult = {
  applied: boolean;
  /** The state the admission is in after this call; null when no such request is known (nothing held). */
  state: DeepResearchAdmissionState | null;
  settlement: DeepResearchSettlement;
  billing: DeepResearchAdmissionBilling | null;
  /** Micro-USD returned to the user by this call or an earlier RELEASE; 0 otherwise. */
  refundedMicroUsd: number;
  /** True when the refund could not move yet (its hold is still open): repeat the RELEASE to finish it. */
  refundPending: boolean;
};

/** What a settlement did to the wallet, before it is shaped for the wire. */
export type DeepResearchSideEffect = { refundedMicroUsd: bigint; refundPending: boolean };

/** The price and the credit, as numbers on the wire, BigInt inside. */
export type DeepResearchMoney = {
  priceMicroUsd: bigint;
  creditAvailableMicroUsd: bigint;
};

/** The plan columns this module reads. Optional so a plan row that predates them reads as unreadable. */
export type DeepResearchPlanRow = {
  id: string;
  isDefault: boolean;
  isTrial: boolean;
  deepResearchJobsPerMonth?: number | null;
  deepResearchJobSize?: string;
  deepResearchOveragePriceMicroUsd?: number | null;
  deepResearchMaxCostMicroUsdPerJob?: number | null;
  deepResearchStartAllowed?: boolean | null;
};

/** The registry numbers of a bought budget, read once per call (auth.deepResearchBudget*). */
export type DeepResearchBudgetSettings = {
  minMicroUsd: number;
  maxMicroUsd: number;
  marginBps: number;
};

/** Everything one admit call reads before it decides. */
export type DeepResearchPlanInForce = {
  /** Null for an administrator, and when the plan cannot be read. */
  facts: DeepResearchPlanFacts | null;
  /** The plan in force as the wallet rule reads it; null for an administrator and when there is none. */
  startPlan: DeepResearchStartPlan | null;
};

/** One account with the plan it is on now. */
export type DeepResearchPerson = DeepResearchPlanInForce & { subject: DeepResearchSubject };

export type DeepResearchContext = DeepResearchPerson & {
  subject: DeepResearchSubject;
  priceMicroUsd: bigint;
  budget: DeepResearchBudgetSettings;
  monthKey: string;
  now: Date;
  /** The newest price rule the caller named; undefined = it named none. */
  callerPolicyVersion: number | undefined;
  /** The price rule a new job of this request gets; null = the older ones. */
  pricePolicyVersion: number | null;
};

export type DeepResearchOwnedClaim = {
  kind: 'owned';
  row: DeepResearchAdmissionRow;
  /** The price the user was shown on an earlier NEEDS_CONSENT answer, if any. */
  quotedMicroUsd: bigint | null;
};

export type DeepResearchClaim =
  DeepResearchOwnedClaim | { kind: 'replay'; row: DeepResearchAdmissionRow };

/** What every answer carries beside the decision: the money cap, the budget held and the picker's range. */
export type DeepResearchExtras = {
  maxCostMicroUsd: number | null;
  budgetMicroUsd: bigint | null;
  terms: DeepResearchBudgetTerms;
};

export type DeepResearchResultInput = {
  outcome: DeepResearchAdmissionOutcome;
  reason: DeepResearchAdmissionReason | null;
  size: DeepResearchJobSize;
  limit: number | null;
  used: number;
  money: DeepResearchMoney;
  /** The job's money cap, the budget held for it and the range a buyer may pick from (ADR-311). */
  maxCostMicroUsd?: number | null;
  budgetMicroUsd?: bigint | null;
  terms?: DeepResearchBudgetTerms;
  pricePolicyVersion?: number | null;
  eligibility?: DeepResearchEligibilityReason;
  optionCaps?: DeepResearchOptionCap[];
  reportRetentionDays?: number | null;
};
