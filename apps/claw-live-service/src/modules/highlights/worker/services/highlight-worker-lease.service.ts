import { Inject, Injectable } from '@nestjs/common';

import { HIGHLIGHT_LEASE_BOARD } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import type { HighlightLeaseBoardPort } from '../../contracts/ports/highlight-lease-board.port';
import type { HighlightJobLease } from '../../contracts/types/highlight-job.types';

/** The lease a gateway call names. Without one, the call is not made. */
@Injectable()
export class HighlightWorkerLeaseService {
  constructor(@Inject(HIGHLIGHT_LEASE_BOARD) private readonly board: HighlightLeaseBoardPort) {}

  required(jobId: string): HighlightJobLease {
    const lease = this.board.leaseOf(jobId);
    if (lease === null) throw new HighlightLeaseLostError();
    return { jobId: lease.jobId, generation: lease.generation, owner: lease.owner };
  }

  /** The held generation, or null for the engine's frames about a job this worker never claimed. */
  generationOf(jobId: string): number | null {
    return this.board.leaseOf(jobId)?.generation ?? null;
  }
}
