import type { HighlightJobLease } from '../types/highlight-job.types';

/**
 * The leases this process holds right now. Provided by engine under HIGHLIGHT_LEASE_BOARD. The
 * highlight worker names its lease on every gateway call, so a call is fenced like a database write.
 */
export type HighlightLeaseBoardPort = {
  /** The lease held on the job, or null. */
  leaseOf(jobId: string): HighlightJobLease | null;
};
