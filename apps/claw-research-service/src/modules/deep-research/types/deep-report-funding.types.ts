import type { DeepResearchPriceLineKey, ModelCostRates } from '@claw/shared-types';

import type { ResearchChargeStatus } from '../../../generated/prisma';
import type { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';

export type DeepReportHoldInput = {
  jobId: string;
  operationId: string;
  /** The most the call may cost. */
  maxMicroUsd: number;
  modelRates: ModelCostRates;
  /** The grant's time runs from here, however often it is answered. */
  createdAt?: Date;
  /** The option that pays; absent = the money kept for the report. */
  lineKey?: DeepResearchPriceLineKey;
};

export type DeepReportHold =
  | { result: DeepJobHoldResult.HELD; grantId: string }
  | { result: DeepJobHoldResult.NO_ROOM | DeepJobHoldResult.REPEAT };

/** A granted call by its grant, or by the name it was asked under. */
export type DeepReportChargeKey = { grantId: string } | { operationId: string };

/** One granted call as the ledger keeps it. */
export type DeepReportCharge = {
  id: string;
  operationId: string;
  status: ResearchChargeStatus;
  maxMicroUsd: bigint;
  createdAt: Date;
  modelRates: unknown;
};

/** How long the answer of one call may be, and the most the call can then cost. */
export type DeepReportCallSize = { maxOutputTokens: number; maxMicroUsd: number };
