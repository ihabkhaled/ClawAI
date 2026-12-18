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
  requested: { maxQueries?: number; maxPages?: number; maxMinutes?: number };
};

/** What auth-service decided, once the start may go on. */
export type DeepJobAdmitted = {
  billing: DeepResearchBillingKind;
  size: DeepResearchJobSize;
  priceMicroUsd: number;
};

export type DeepAllowanceClientApi = {
  admit(input: {
    userId: string;
    requestId: string;
    confirmedPaid: boolean;
  }): Promise<DeepResearchAdmissionResult>;
  settle(input: DeepResearchSettleRequest): Promise<void>;
  allowance(userId: string): Promise<DeepResearchAllowanceSnapshot>;
};
