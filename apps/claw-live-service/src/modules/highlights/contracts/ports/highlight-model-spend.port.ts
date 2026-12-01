import type { ChargePort } from './highlight-charge.port';

/**
 * The part of ChargePort the model gateway needs, plus settling by request id. Provided by billing
 * under HIGHLIGHT_MODEL_SPEND_PORT.
 */
export type HighlightModelSpendPort = Pick<ChargePort, 'reserveModelSpend' | 'settleSpend'> & {
  /**
   * Settles the job's open reservation of this request id, if one is open (ADR-250: a recorded
   * reply may be charged by a later claim). Returns what was counted, or `microUsd` when nothing
   * was open. A reservation is settled once.
   */
  settleRecordedModelSpend: (jobId: string, requestId: string, microUsd: bigint) => Promise<bigint>;
};
