import type { HighlightPlatformChargeCategory } from '../enums/highlight-platform-charge-category.enum';

/** One platform call that may be charged: who pays, for which step, under which request id. */
export type HighlightPlatformCall = {
  category: HighlightPlatformChargeCategory;
  jobId: string;
  userId: string;
  /** The call's request id, with no attempt number the stage did not give it: it is the idempotency key. */
  requestId: string;
  signal: AbortSignal;
};

/** What the call came to, once it ended. */
export type HighlightPlatformWork<TValue> = {
  value: TValue;
  /**
   * The call answered with something the stage can use. Only then is it charged: a failed, blocked,
   * unreadable or cut-off call is the platform's cost.
   */
  isUsable: boolean;
  /** What the provider reported the winning call cost, in micro-USD. Null when it cannot be known. */
  costMicroUsd: bigint | null;
};
