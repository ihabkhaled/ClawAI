import { Inject, Injectable } from '@nestjs/common';

import { HighlightJobStatus } from '../../../../generated/prisma';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import { HighlightGatewayRepository } from '../repositories/highlight-gateway.repository';
import type { HighlightGatewayJob } from '../types/highlight-gateway-record.types';
import type { HighlightGatewayLease } from '../types/highlight-gateway.types';
import { highlightLeaseRefusal } from '../utilities/highlight-gateway-refusal.utility';

/**
 * The binding of every call that spends or uses a provider: the job, read here from the database,
 * exists, is running under exactly the lease the caller names, and nobody asked to stop it. The user
 * is the job's user; the caller never names one. The feature switch and the kill switch are checked
 * here too, so an operator who flips one stops spending even if the worker itself ignores it.
 */
@Injectable()
export class HighlightGatewayLeaseManager {
  constructor(
    private readonly repository: HighlightGatewayRepository,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
  ) {}

  async runningJob(lease: HighlightGatewayLease): Promise<HighlightGatewayJob> {
    const job = await this.job(lease.jobId);
    if (job === null) throw highlightLeaseRefusal('no such job');
    const isHeld =
      job.generation === lease.generation &&
      job.leaseOwner === lease.owner &&
      job.leaseExpiresAt !== null &&
      job.leaseExpiresAt.getTime() > Date.now();
    if (!isHeld) throw highlightLeaseRefusal('the lease is not held');
    if (job.status !== HighlightJobStatus.RUNNING) {
      throw highlightLeaseRefusal('the job is not running');
    }
    if (job.cancelRequestedAt !== null || job.deleteRequestedAt !== null) {
      throw highlightLeaseRefusal('the job is stopping');
    }
    // An unreadable policy throws here: nothing is spent while the switch cannot be read.
    const { config } = await this.policy.active();
    if (!config.featureEnabled || config.killSwitch) {
      throw highlightLeaseRefusal('Highlight Studio is switched off');
    }
    return job;
  }

  /** The job as the database has it now; null when it is gone or tombstoned. */
  async job(jobId: string): Promise<HighlightGatewayJob | null> {
    const [job, tombstone] = await Promise.all([
      this.repository.findJob(jobId),
      this.repository.findTombstone(jobId),
    ]);
    return tombstone === null ? job : null;
  }

  /** True when the user (or an administrator) asked the job to stop, or it is gone. */
  async isStopping(jobId: string): Promise<boolean> {
    const job = await this.job(jobId);
    return job === null
      ? true
      : job.cancelRequestedAt !== null ||
          job.deleteRequestedAt !== null ||
          job.status === HighlightJobStatus.CANCELLING ||
          job.status === HighlightJobStatus.DELETING;
  }
}
