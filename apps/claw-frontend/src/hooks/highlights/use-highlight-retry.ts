import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useCallback } from 'react';

import { HIGHLIGHT_RETRY_PARAM } from '@/constants/highlight.constants';
import { HighlightRetrySourceNote } from '@/enums/highlight.enum';
import { useHighlightRetryAdvance } from '@/hooks/highlights/use-highlight-retry-advance';
import { useHighlightRetryApply } from '@/hooks/highlights/use-highlight-retry-apply';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { HighlightRetryInput, UseHighlightRetryResult } from '@/types/highlight.types';

/**
 * `/highlights/new?retry=<jobId>`: reads the earlier job's retry draft once, fills the wizard,
 * checks the source again and stops where the user must decide. It never creates a job.
 */
export function useHighlightRetry(input: HighlightRetryInput): UseHighlightRetryResult {
  const jobId = useSearchParams().get(HIGHLIGHT_RETRY_PARAM) ?? '';
  const draft = useQuery({
    queryKey: queryKeys.highlights.retryDraft(jobId),
    queryFn: () => highlightRepository.getRetryDraft(jobId),
    enabled: jobId !== '' && input.enabled,
    // Read once per visit: its source token is fresh and must not be reused or swapped mid-way.
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
  const applied = useHighlightRetryApply(draft.data, input);
  useHighlightRetryAdvance(applied.isApplied, input);
  const { refetch } = draft;
  const { probe, upload } = input.source;
  // "Pick it again" is answered by a file; "still here" holds only until another file is chosen.
  const isNoteOver =
    applied.sourceNote === HighlightRetrySourceNote.FILE_GONE
      ? probe !== null
      : upload.fileName !== null;

  return {
    isRetry: jobId !== '',
    isError: draft.isError,
    isPrefilled: applied.isApplied,
    sourceNote: isNoteOver ? null : applied.sourceNote,
    reload: useCallback((): void => void refetch(), [refetch]),
  };
}
