import type { HighlightJobLease } from '../types/highlight-job.types';

/** Provided by retention under HIGHLIGHT_DELETION_PORT; called by the engine for a DELETING job. */
export type DeletionPort = {
  /**
   * Cancels uploads, releases holds, writes the tombstone, cascades the job's rows and removes its
   * files and replay buffer. The immutable money and rights rows stay. Idempotent.
   */
  purgeJob(lease: HighlightJobLease): Promise<void>;
};
