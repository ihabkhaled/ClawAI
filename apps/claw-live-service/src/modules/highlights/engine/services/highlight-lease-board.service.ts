import { Injectable } from '@nestjs/common';

import type { HighlightLeaseBoardPort } from '../../contracts/ports/highlight-lease-board.port';
import type { HighlightJobLease } from '../../contracts/types/highlight-job.types';

/** Written by the reconciler: a lease is on the board while its run is. */
@Injectable()
export class HighlightLeaseBoardService implements HighlightLeaseBoardPort {
  private readonly held = new Map<string, HighlightJobLease>();

  hold(lease: HighlightJobLease): void {
    this.held.set(lease.jobId, lease);
  }

  /** Drops the lease only while it is still the one on the board: a newer claim stays. */
  drop(lease: HighlightJobLease): void {
    if (this.held.get(lease.jobId)?.generation === lease.generation) this.held.delete(lease.jobId);
  }

  leaseOf(jobId: string): HighlightJobLease | null {
    return this.held.get(jobId) ?? null;
  }
}
