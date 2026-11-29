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
   */
  withFixedCharge<TResult>(
    charge: HighlightFixedCharge,
    work: () => Promise<TResult>,
  ): Promise<HighlightChargeOutcome<TResult>>;
  /**
   * Atomically reserves `maxMicroUsd` of the job's approved maximum. Serialized per job: two
   * concurrent calls never both succeed when together they would pass the cap. Succeeds only when
   * `charged + the job's open reservations + maxMicroUsd <= approvedMaxMicroUsd`, else PAUSED with
   * APPROVED_CAP. A job has one lease holder, so its open reservations may live in that process; a
   * lost lease aborts the calls that held them.
   *
   * Every priced call goes through it: `withFixedCharge` inside, and the model gateway's
   * `invokePicked` (the call's maximum is its token ceiling at the pick's rate).
   */
  reserveSpend(jobId: string, maxMicroUsd: bigint): Promise<HighlightSpendReservation>;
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
