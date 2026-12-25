import type { QuotaWindow } from '@claw/shared-types';

import type { HighlightTokenReserveKind } from '../enums/highlight-token-reserve-kind.enum';

/**
 * The part of the user's entitlements that says how many tokens are left: the shape of
 * `UserEntitlements['quota']` (auth-service), so the answer is passed in as it came.
 */
export type HighlightTokenQuota = {
  dailyLimit: number;
  used: number;
  unlimited: boolean;
  adminBypass: boolean;
  /** The plan's monthly usage limit (REQ-QUOTA-001). Absent means not reached. */
  providerCostReached?: boolean;
  /** The user's bought credit pays past the token windows. */
  boughtCreditContinues?: boolean;
  /** Every enforced window. Absent (an older auth-service) means the day only. */
  windows?: ReadonlyArray<{ window: QuotaWindow; limit: number | null; used: number }>;
};

/** What a picked call asks to hold before it is made. */
export type HighlightTokenReserveInput = {
  jobId: string;
  userId: string;
  /** The attempt's chat request id: one hold each (`<id>`, `<id>:repair`, `<id>:f1` ...). */
  holdKey: string;
  /** The stored-call key: the request id without its repair suffix. */
  requestId: string;
  estimatedTokens: number;
};

/** The handle of a held estimate. */
export type HighlightTokenHold = {
  id: string;
  userId: string;
  /** What auth counted (0 for an administrator, who is not metered). */
  heldTokens: number;
};

export type HighlightTokenReservation =
  | { kind: HighlightTokenReserveKind.HELD; hold: HighlightTokenHold }
  | { kind: HighlightTokenReserveKind.EMPTY }
  | { kind: HighlightTokenReserveKind.UNAVAILABLE };

/** What a call really used, as the provider reported it (hidden thinking is not added). */
export type HighlightTokenUsage = {
  inputTokens: number;
  outputTokens: number;
  provider: string;
  model: string;
};

/** What the start gates read of a caller. */
export type HighlightTokenCaller = {
  isAdmin: boolean;
  tokenQuota: HighlightTokenQuota | null;
};
