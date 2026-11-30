import type { HighlightChargeOutcome, HighlightFixedCharge } from '../types/highlight-charge.types';
import type { HighlightSplitOpen } from '../types/highlight-split-charge.types';

/**
 * `ChargePort.withFixedCharge` in two steps, for a caller whose work runs in another process (the
 * highlight worker, through the gateway). Provided by billing under HIGHLIGHT_SPLIT_CHARGE_PORT.
 *
 * Every step may be repeated after a lost answer and moves money once: `open` returns the open
 * reservation it made before, `commit` of a charged key answers from the ledger, and `abort` acts
 * only on a reservation that is still open and uncharged. Steps of one key run one at a time.
 * `generation` is the lease generation the caller proved; a reservation of another generation is
 * never committed or aborted by it.
 */
export type HighlightSplitChargePort = {
  open(charge: HighlightFixedCharge, generation: number): Promise<HighlightSplitOpen>;
  /**
   * Writes the ledger row and settles the hold at `dueMicroUsd`, never more than the price and never
   * below zero. A key already charged answers its ledger amount. Throws
   * HighlightError(HIGHLIGHT_INVALID_STATE) when no reservation of this generation is open.
   */
  commit(
    charge: HighlightFixedCharge,
    generation: number,
    dueMicroUsd: bigint,
  ): Promise<HighlightChargeOutcome<null>>;
  /** Releases the hold of an uncharged, open reservation. A no-op otherwise. */
  abort(jobId: string, generation: number, idempotencyKey: string): Promise<void>;
  /**
   * What the ledger holds for a key, or null. Throws when the row belongs to another user or job.
   * A repeated commit after the lease moved on reads this: it moves no money.
   */
  charged(idempotencyKey: string, jobId: string, userId: string): Promise<bigint | null>;
};
