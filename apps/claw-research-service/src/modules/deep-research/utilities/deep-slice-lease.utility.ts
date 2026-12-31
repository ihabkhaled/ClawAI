import type { ResearchJobRepository } from '../repositories/research-job.repository';
import type { DeepJobSliceContext } from '../types/deep-research.types';
import { sliceLeaseUntil } from './deep-job-limits.utility';

/**
 * Renews the lease before a slow or paid step, for a full lease from now. False = send nothing more: another worker
 * has the job, or its owner asked to cancel or to finish. `callTimeoutMs` is the longest the next call may take: the
 * lease then covers that call and a full lease after it.
 */
export async function renewSliceLease(
  jobs: Pick<ResearchJobRepository, 'heartbeat'>,
  context: DeepJobSliceContext,
  callTimeoutMs = 0,
): Promise<boolean> {
  const until = new Date(sliceLeaseUntil(context).getTime() + callTimeoutMs);
  const held = await jobs.heartbeat(context.job.id, context.leaseToken, until);
  return held !== null && !held.cancelRequested && !held.finishing;
}
