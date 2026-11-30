import type { HighlightWalletJob } from '../types/highlight-wallet.types';

/** What jobs really took from a user's wallet (HIGHLIGHT_WALLET_CHARGE_PORT). */
export type HighlightWalletChargePort = {
  /**
   * Integer micro-USD per job id, from auth's ledger. Null for a job whose figure cannot be read
   * now: never a reserved amount or an estimate in its place.
   */
  chargesFor(
    userId: string,
    jobs: readonly HighlightWalletJob[],
  ): Promise<ReadonlyMap<string, number | null>>;
};
