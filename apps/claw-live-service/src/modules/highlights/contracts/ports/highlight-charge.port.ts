import type {
  HighlightChargeOutcome,
  HighlightFixedCharge,
  HighlightSpendReservation,
  HighlightSpendTicket,
} from '../types/highlight-charge.types';

/**
 * Fixed-price (HIGHLIGHT_STUDIO) money, and the job's approved-maximum counter that every priced
 * call checks. Provided by billing under HIGHLIGHT_CHARGE_PORT.
 *
 * Why a reservation and not a "can I spend" check: OBSERVE windows, JUDGE batches and RENDER
 * renditions run concurrently, so a check followed by the spend lets two units both pass and both
 * spend past `approvedMaxMicroUsd`. `reserveSpend` checks and reserves in one step.
 */
export type ChargePort = {
  /**
   * Reserves spend (see `reserveSpend`), holds the amount, runs `work`, finalizes the hold when it
   * succeeds and releases it when it throws, then settles the ticket. A key that was already charged
   * runs the work again without charging twice. A zero amount skips the hold. Returns PAUSED
   * (without running the work) when the wallet refuses or the approved cap would be passed.
   *
   * `dueFor` charges only the share that was delivered: it is asked once, after the work, what is
   * due for its result. The answer is settled instead of the held amount, never more than it and
   * never below zero; a throw releases the hold and charges nothing. Absent: the whole amount. On a
   * replay of a charged key nothing more is charged, whatever it would answer.
   */
  withFixedCharge<TResult>(
    charge: HighlightFixedCharge,
    work: () => Promise<TResult>,
    dueFor?: (value: TResult) => bigint,
  ): Promise<HighlightChargeOutcome<TResult>>;
  /**
   * Atomically reserves `maxMicroUsd` of the job's approved maximum. Serialized per job: two
   * concurrent calls never both succeed when together they would pass the cap. Succeeds only when
   * `charged + the job's open reservations + maxMicroUsd <= approvedMaxMicroUsd`, else PAUSED with
   * APPROVED_CAP. Every open reservation is a database row (`highlight_spend_reservations`), never
   * only the lease holder's memory: after a crash, recovery settles or releases it.
   *
   * Every priced call goes through a reservation: `withFixedCharge` inside, and the model gateway's
   * `invokePicked` through `reserveModelSpend`.
   */
  reserveSpend(jobId: string, maxMicroUsd: bigint): Promise<HighlightSpendReservation>;
  /**
   * `reserveSpend` for one picked model call, keyed by its request id, so recovery after a crash can
   * find what the call recorded in `highlight_model_calls`. The maximum is the call's token ceiling
   * at the pick's rate. Throws HighlightError(HIGHLIGHT_INVALID_STATE) while a reservation for the
   * same request id is still open; the caller retries the unit.
   */
  reserveModelSpend(
    jobId: string,
    requestId: string,
    maxMicroUsd: bigint,
  ): Promise<HighlightSpendReservation>;
  /**
   * Closes a ticket and counts the call against the job. `actualMicroUsd` is the cost the call
   * disclosed. `null` means the cost was not disclosed (chat tells only pay-as-you-go users the cost
   * of a call), and then the call counts at its reserved maximum: unknown is never zero, so the cap
   * holds for every user. Returns the amount counted. Settling the same ticket again returns the
   * same amount and counts nothing twice. Call it exactly once per ticket: with `0n` for a call that
   * certainly spent nothing (refused before it was sent), with `null` for a call whose outcome or
   * cost is unknown (a timeout may still have been paid for).
   */
  settleSpend(ticket: HighlightSpendTicket, actualMicroUsd: bigint | null): Promise<bigint>;
};
