import type { ModelCostRates } from '@claw/shared-types';

import type { ResearchChargeStatus } from '../../../generated/prisma';
import type { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';

export type DeepReportHoldInput = {
  jobId: string;
  operationId: string;
  /** The most the call may cost. */
  maxMicroUsd: number;
  modelRates: ModelCostRates;
};

export type DeepReportHold =
  | { result: DeepJobHoldResult.HELD; grantId: string }
  | { result: DeepJobHoldResult.NO_ROOM | DeepJobHoldResult.REPEAT };

/** One granted call as the ledger keeps it. */
export type DeepReportCharge = {
  operationId: string;
  status: ResearchChargeStatus;
  modelRates: unknown;
};

/** How long the answer of one call may be, and the most the call can then cost. */
export type DeepReportCallSize = { maxOutputTokens: number; maxMicroUsd: number };
