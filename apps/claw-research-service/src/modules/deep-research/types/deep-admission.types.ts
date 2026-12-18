import type {
  DeepResearchAdmissionResult,
  DeepResearchAllowanceSnapshot,
  DeepResearchBillingKind,
  DeepResearchJobOrigin,
  DeepResearchJobSize,
  DeepResearchSettleRequest,
} from '@claw/shared-types';

import type { DeepJobCaps } from './deep-research.types';

/** The registry numbers of admission, sizing and settlement, read once per use. */
export type DeepAdmissionLimits = {
  standard: Pick<DeepJobCaps, 'maxQueries' | 'maxPages' | 'maxMinutes'>;
  large: Pick<DeepJobCaps, 'maxQueries' | 'maxPages' | 'maxMinutes'>;
  /** What a start gets when the caller named no number: the page left as is, and every chat start (registry). */
  defaults: Pick<DeepJobCaps, 'maxQueries' | 'maxPages' | 'maxMinutes'>;
  startsPerUserPerDay: number;
  /** Queue places kept for paid plans (registry); always held below the queue cap. */
  queuePlacesReservedForPaid: number;
  /** A Free job that waited this long counts as paid in the queue order (registry). */
  freeJobPriorityAfterMinutes: number;
  retentionDays: number;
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
  requested: { maxQueries?: number; maxPages?: number; maxMinutes?: number };
};

/** What auth-service decided, once the start may go on. */
export type DeepJobAdmitted = {
  billing: DeepResearchBillingKind;
  size: DeepResearchJobSize;
  priceMicroUsd: number;
  /** The job's money cap from auth-service (the plan's, or a bought budget less the margin); null = it set none. */
  maxCostMicroUsd: number | null;
};

export type DeepAllowanceClientApi = {
  admit(input: {
    userId: string;
    requestId: string;
    confirmedPaid: boolean;
    budgetMicroUsd?: number;
  }): Promise<DeepResearchAdmissionResult>;
  settle(input: DeepResearchSettleRequest): Promise<void>;
  allowance(userId: string): Promise<DeepResearchAllowanceSnapshot>;
};
