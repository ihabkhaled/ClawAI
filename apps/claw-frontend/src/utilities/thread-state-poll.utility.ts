import {
  THREAD_STATE_POLL_MS,
  THREAD_STATE_SETTLED_STATUSES,
} from '@/constants/thread-publication.constants';
import type { ThreadGenerationState } from '@/types/thread-publication.types';

/**
 * How often the owner state is read again. A settled draft stops the poll, except while an edit of
 * it is still being reviewed: reading the state is also what records that review's verdict.
 */
export function threadStatePollMs(state: ThreadGenerationState | undefined): number | false {
  if (state?.pendingRevisionId) {
    return THREAD_STATE_POLL_MS;
  }
  return THREAD_STATE_SETTLED_STATUSES.includes(state?.status ?? '') ? false : THREAD_STATE_POLL_MS;
}
