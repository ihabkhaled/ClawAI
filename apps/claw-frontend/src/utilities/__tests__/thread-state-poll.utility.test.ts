import { describe, expect, it } from 'vitest';

import { ApiClientError } from '@/services/shared/api-client';
import type { ThreadGenerationState } from '@/types/thread-publication.types';
import { resolveThreadErrorMessage } from '@/utilities/thread-error-message.utility';
import { threadStatePollMs } from '@/utilities/thread-state-poll.utility';

const state = (over: Partial<ThreadGenerationState>): ThreadGenerationState => ({
  publicationId: 'p1',
  publicationStatus: 'DRAFT',
  jobId: 'j1',
  status: 'WAITING_FOR_REVIEW',
  stage: 'READY_FOR_REVIEW',
  round: 1,
  safeErrorCode: null,
  draft: null,
  ...over,
});

// 2026-11-29: after an edit the page stopped reading, so the review never finished for the owner.
describe('threadStatePollMs', () => {
  it('keeps reading while an edit review is pending, and stops once settled', () => {
    expect(threadStatePollMs(state({ pendingRevisionId: 'r2' }))).toBe(3000);
    expect(threadStatePollMs(state({ pendingRevisionId: null }))).toBe(false);
    expect(threadStatePollMs(state({ status: 'RUNNING' }))).toBe(3000);
    expect(threadStatePollMs(undefined)).toBe(3000);
  });

  it('says the previous edit is still in review instead of "cancel the generation first"', () => {
    const refused = new ApiClientError({
      message: 'conflict',
      status: 409,
      code: 'THREAD_REVISION_REVIEW_IN_PROGRESS',
    });

    expect(resolveThreadErrorMessage(refused)).toEqual({
      key: 'chat.threadProgress.startError.revisionInProgress',
    });
  });
});
