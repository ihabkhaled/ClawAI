import type { PaidRequestGate } from '../../../common/types/paid-request.types';

/** The job whose money a paid call is held against. */
export type DeepLedgerJob = {
  id: string;
  leaseToken: string | null;
  pricePolicyVersion: number | null;
};

export type DeepChargeHoldInput = {
  jobId: string;
  leaseToken: string;
  operationId: string;
  lineKey: string;
  /** The most the call may cost. */
  maxMicroUsd: number;
};

/** The holds of one call that may send several requests, and how they ended. */
export type DeepJobRequestCharges = {
  gate: PaidRequestGate;
  /** The vendor answered every request sent. */
  answered: () => Promise<void>;
  /** The call failed; `rejectedLast` when the last request was turned away unbilled ("too many requests"). */
  failed: (rejectedLast: boolean) => Promise<void>;
};
