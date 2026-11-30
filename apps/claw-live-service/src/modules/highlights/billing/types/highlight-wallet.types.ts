import type { HighlightSpendKind } from '../../../../generated/prisma';

/** One job's hold ids, as auth-service knows them. */
export type HighlightDebitGroup = {
  /** The job id. */
  key: string;
  requestIds: string[];
};

export type HighlightHoldKey = {
  jobId: string;
  kind: HighlightSpendKind;
  reservationKey: string;
};
