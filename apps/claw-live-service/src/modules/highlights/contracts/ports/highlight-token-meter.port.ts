import type {
  HighlightTokenHold,
  HighlightTokenReservation,
  HighlightTokenReserveInput,
  HighlightTokenUsage,
} from '../types/highlight-token.types';

/**
 * The user's daily token allowance, held per call (ADR-257). Provided by the tokens module under
 * HIGHLIGHT_TOKEN_METER_PORT, in the API role only: the worker has no secret and no route. The
 * counter is auth-service's quota window; this port counts nothing itself.
 */
export type HighlightTokenMeterPort = {
  /**
   * Holds `estimatedTokens` before a call. EMPTY: no window has room (pause the job on TOKENS).
   * UNAVAILABLE: the meter could not answer (retry, never a pause, never free). A busy attempt
   * throws HIGHLIGHT_INVALID_STATE.
   */
  reserve(input: HighlightTokenReserveInput): Promise<HighlightTokenReservation>;
  /** Replaces the hold by what the call really used. Once only: a closed hold is left alone. */
  settle(hold: HighlightTokenHold, usage: HighlightTokenUsage): Promise<void>;
  /** Gives the hold back (a reply the user may not be charged for). Repeatable. */
  release(hold: HighlightTokenHold): Promise<void>;
  /** The job was deleted: gives back every hold it still has. Returns how many. */
  releaseForJob(jobId: string): Promise<number>;
};
