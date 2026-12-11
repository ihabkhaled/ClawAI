/** The automatic refund of a job that delivered no clip. */
export enum HighlightRefundStatus {
  /** Owed and not confirmed yet. */
  PENDING = 'PENDING',
  /** Done: what the job took is back in the wallet (0 when it took nothing). */
  REFUNDED = 'REFUNDED',
}
