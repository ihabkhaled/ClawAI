import type { FencedTx } from '../types/highlight-stage.types';
import type { HighlightJobLease } from '../types/highlight-job.types';

/**
 * Every worker write. The transaction first renews the lease with a conditional update on
 * (job, generation, writable status) and checks the tombstone; a stale holder gets
 * HighlightLeaseLostError and nothing is written. Provided by the engine under HIGHLIGHT_FENCED_WRITER.
 */
export type HighlightFencedWriterPort = {
  commit<TResult>(
    lease: HighlightJobLease,
    write: (tx: FencedTx) => Promise<TResult>,
  ): Promise<TResult>;
};
