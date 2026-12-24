import { OMNI_OPERATION_PREFIX } from '../constants/video-generation.constants';
import type { VideoStaleJobRecord } from '../types/video-generation.types';
import { videoWaitBudgetMs } from './video-wait-budget.utility';

/**
 * True for a running row whose vendor job can be read again after a restart, while its payment hold
 * still has time left. Every stored operation id names a job the vendor keeps (Veo operation, xAI
 * request id, OpenRouter and Omni job id) except `omni:<uuid>`, a file of the process that made it.
 * Anything else is ended by the stale sweep, which releases the hold.
 */
export function isResumableVideoRow(
  row: Pick<VideoStaleJobRecord, 'providerOperationId' | 'startedAt'>,
  now: number,
): boolean {
  return (
    row.providerOperationId !== null &&
    !row.providerOperationId.startsWith(OMNI_OPERATION_PREFIX) &&
    row.startedAt !== null &&
    videoWaitBudgetMs(Number.POSITIVE_INFINITY, now - row.startedAt.getTime()) > 0
  );
}
