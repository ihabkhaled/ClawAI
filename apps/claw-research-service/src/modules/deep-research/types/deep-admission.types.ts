import type { DeepResearchScope } from './deep-research-scope.types';
import type {
  DeepResearchAdmissionResult,
  DeepResearchAllowanceSnapshot,
  DeepResearchBillingKind,
  DeepResearchBudgetChoice,
  DeepResearchExtendRequest,
  DeepResearchExtendResult,
  DeepResearchJobOrigin,
  DeepResearchJobSize,
  DeepResearchLineFacts,
  DeepResearchMoneyView,
  DeepResearchQuoteLine,
  DeepResearchSettleRequest,
} from '@claw/shared-types';

import type { DeepDisclosureDecision } from './deep-disclosure.types';
import type { DeepJobOptionTerms } from './deep-job-option.types';
import type { DeepJobCaps } from './deep-research.types';

/** The registry numbers of admission, sizing and settlement, read once per use. */
export type DeepAdmissionLimits = {
  standard: Pick<DeepJobCaps, 'maxQueries' | 'maxPages' | 'maxMinutes'>;
  large: Pick<DeepJobCaps, 'maxQueries' | 'maxPages' | 'maxMinutes'>;
  /** What a start gets when the caller named no number: the page left as is, and every chat start (registry). */
  defaults: Pick<DeepJobCaps, 'maxQueries' | 'maxPages' | 'maxMinutes'>;
  startsPerUserPerDay: number;
  maxQueuedFreeJobs: number;
  retentionDays: number;
  /** Days before its delete date a report's owner is told; 0 = never. */
  expiryNoticeDays: number;
  allowanceTimeoutMs: number;
  settlementRetrySeconds: number;
  settlementBatch: number;
  admissionStaleSeconds: number;
  pendingWaitMs: number;
};

export type DeepSizeBounds = DeepAdmissionLimits['standard'];

/** The model the owner picked to write the report. */
export type DeepJobModelChoice = { provider: string; model: string };

/** One start, whichever door it came through. The key is already scoped to the user. */
export type DeepJobStartRequest = {
  userId: string;
  origin: DeepResearchJobOrigin;
  requestKey: string;
  topic: string;
  questions: string[];
  threadId: string | null;
  focus: string | null;
  language: string | null;
  model: DeepJobModelChoice | null;
  chatUserMessageId: string | null;
  chatAssistantMessageId: string | null;
  confirmedPaid: boolean;
  /** The price the person saw. `confirmedPaid` is believed only for exactly this price. */
  confirmedPriceMicroUsd: number | null;
  /** Buy this job with a budget, micro-USD (ADR-311); null = the plan's count or the flat price. Never trusted: auth-service checks the range. */
  budgetMicroUsd: number | null;
  /** The options added at the price the person saw, inside the budget. auth-service checks each one. */
  options?: DeepResearchQuoteLine[];
  /** What to do when the budget is used up; absent = ask. */
  budgetChoice?: DeepResearchBudgetChoice;
  /** The second limit the person accepted, as a whole budget. */
  secondLimitMicroUsd?: number;
  requested: { maxQueries?: number; maxPages?: number; maxMinutes?: number };
  /** The person's answer to the privacy warning, bound to the exact text. */
  disclosureConsent?: DeepDisclosureDecision;
  /** Which languages to search and which publication dates; absent = automatic. */
  scope?: DeepResearchScope;
};

/** What auth-service decided, once the start may go on. */
export type DeepJobAdmitted = {
  billing: DeepResearchBillingKind;
  size: DeepResearchJobSize;
  priceMicroUsd: number;
  /** The job's money cap from auth-service (the plan's, or a bought budget less the margin); null = it set none. */
  maxCostMicroUsd: number | null;
  /** The price rule the job runs by; null = the older ones. */
  pricePolicyVersion: number | null;
  /** The most each added option may spend; absent = none. */
  optionCaps?: DeepJobOptionTerms[];
  /** Days the report is kept, frozen by auth-service: 0 = never deleted; absent = the platform-wide number. */
  reportRetentionDays?: number;
};

/** What auth-service needs to work out the money an owner sees. Facts and ids only. */
export type DeepAllowanceMoneyRequest = {
  userId: string;
  requestId: string;
  pricePolicyVersion: number;
  /** Held for calls in flight and set aside for the report, as cost. */
  heldCostMicroUsd: number;
  lines: DeepResearchLineFacts[];
};

export type DeepAllowanceClientApi = {
  admit(input: {
    userId: string;
    requestId: string;
    confirmedPaid: boolean;
    budgetMicroUsd?: number;
    pricePolicyVersion?: number;
  }): Promise<DeepResearchAdmissionResult>;
  settle(input: DeepResearchSettleRequest): Promise<void>;
  money(input: DeepAllowanceMoneyRequest): Promise<DeepResearchMoneyView | null>;
  extend(input: DeepResearchExtendRequest): Promise<DeepResearchExtendResult>;
  allowance(userId: string): Promise<DeepResearchAllowanceSnapshot>;
};
