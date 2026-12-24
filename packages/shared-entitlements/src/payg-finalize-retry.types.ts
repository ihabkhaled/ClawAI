import type { PaygHold } from './payg-meter.types';

/** One settle auth-service has not confirmed yet: the exact body, so a retry sends the same bytes. */
export type PaygPendingFinalize = {
  reservationId: string;
  body: Record<string, unknown>;
  hold: PaygHold;
  attempts: number;
  firstFailedAt: string;
};

/**
 * Where a service keeps unconfirmed settles so a restart does not lose them.
 * Optional: without one the retry lives in memory only.
 */
export type PaygFinalizeStore = {
  save(entry: PaygPendingFinalize): Promise<void>;
  remove(reservationId: string): Promise<void>;
  /** Oldest first; at most `limit` entries when given. */
  loadPending(limit?: number): Promise<readonly PaygPendingFinalize[]>;
};

/** A number, or a function read each time it is used, so an admin-edited registry setting applies without a restart. */
export type PaygRetrySetting = number | (() => number);

export type PaygFinalizeRetryOptions = {
  finalizeRetryBaseDelayMs?: PaygRetrySetting;
  finalizeRetryMaxDelayMs?: PaygRetrySetting;
  finalizeRetryMaxPending?: PaygRetrySetting;
  /** Wait between two sweeps of the store for settles no process is retrying (needs a `finalizeStore`). */
  finalizeReplayIntervalMs?: PaygRetrySetting;
  /** Settles one sweep sends, oldest first. */
  finalizeReplayBatchSize?: PaygRetrySetting;
  finalizeStore?: PaygFinalizeStore;
};

/** What one send of a pending settle came to. */
export type PaygFinalizeAttempt = 'BOOKED' | 'RETRY' | 'REFUSED';
