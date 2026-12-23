import type {
  EntitlementsAdapter,
  FeatureReleaseReason,
  FeatureReservation,
  FeatureSettlementOutcome,
} from './entitlements-adapter';

export type FileReservationKeyParts = {
  userMessageId: string;
  /** Which file of the turn, from 0. */
  operationIndex: number;
  /** 0 for the first run, raised by a user regenerate and never by a retry. */
  regenerateCounter: number;
};

export type FileAllowanceRunInput<T> = {
  /** With `renewFeatureLease` the hold carries a lease, so a crash of this run is seen at once. */
  adapter: Pick<EntitlementsAdapter, 'reserveFeatureUsage' | 'settleFeatureUsage'> &
    Partial<Pick<EntitlementsAdapter, 'renewFeatureLease'>>;
  userId: string;
  feature: 'FILE_GENERATION' | 'FILE_TRANSFORM';
  requestId: string;
  /**
   * The caller already holds a slot for this file: nothing is reserved, and that hold is settled. Null: the file
   * is counted elsewhere or not at all.
   */
  heldReservationId?: string | null;
  /**
   * Does the work. `verified` is true only when the output was reopened and checked. `releaseReason` says why there
   * is no file when the work did not fail. `releaseCode` says how a try without a file ended (an error code of
   * `FILE_TRY_END_CODES`), which decides whether its model tokens are given back.
   */
  work: () => Promise<{
    verified: boolean;
    value: T;
    releaseReason?: FeatureReleaseReason;
    releaseCode?: string;
  }>;
  onSettleError?: (error: unknown, outcome: FeatureSettlementOutcome) => void;
};

export type FeatureLease = {
  adapter: Partial<Pick<EntitlementsAdapter, 'renewFeatureLease'>>;
  /** Null for an unmetered caller. */
  reservationId: string | null;
  leaseOwner: string;
  /** As auth-service answered the reservation; an older one answers none and nothing is renewed. */
  leaseSeconds: number | null | undefined;
};

export type FileAllowanceRunResult<T> =
  | { allowed: true; verified: boolean; value: T }
  | { allowed: false; reservation: Extract<FeatureReservation, { allowed: false }> };
