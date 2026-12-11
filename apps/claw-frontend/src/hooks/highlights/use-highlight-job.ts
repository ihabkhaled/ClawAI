import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import { SseConnectionHealth } from '@/enums/sse-connection-health.enum';
import { useBoundedPoll } from '@/hooks/highlights/use-bounded-poll';
import { useHighlightJobStream } from '@/hooks/highlights/use-highlight-job-stream';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseHighlightJobResult } from '@/types/highlight.types';
import { hasActiveHighlightPublication } from '@/utilities/highlight-clip.utility';
import { isHighlightClipRecutting } from '@/utilities/highlight-recut.utility';
import { isHighlightJobTerminal } from '@/utilities/highlight-stream.utility';

/** One job and its clips: read once, then pushed by the stream, polled only if the stream is lost. */
export function useHighlightJob(jobId: string): UseHighlightJobResult {
  const client = useQueryClient();
  const [connectionKey, setConnectionKey] = useState(0);
  const jobQuery = useQuery({
    queryKey: queryKeys.highlights.job(jobId),
    queryFn: () => highlightRepository.getJob(jobId),
  });
  const clipsQuery = useQuery({
    queryKey: queryKeys.highlights.clips(jobId),
    queryFn: () => highlightRepository.listClips(jobId),
  });
  const job = jobQuery.data ?? null;
  const clips = clipsQuery.data?.items ?? [];
  // The stream stays open while the job runs, and afterwards while an upload can still change.
  const isOpen =
    job !== null && (!isHighlightJobTerminal(job) || hasActiveHighlightPublication(clips));
  const stream = useHighlightJobStream(jobId, isOpen, connectionKey);
  const isLost = isOpen && stream.health === SseConnectionHealth.LOST;
  const reload = useCallback((): void => {
    void client.invalidateQueries({ queryKey: queryKeys.highlights.job(jobId) });
    void client.invalidateQueries({ queryKey: queryKeys.highlights.clips(jobId) });
  }, [client, jobId]);
  // A new cut is rendered after the job ended, when no stream is open.
  useBoundedPoll(isLost || clips.some(isHighlightClipRecutting), reload);

  return {
    job,
    clips,
    isLoading: jobQuery.isLoading,
    isError: jobQuery.isError && job === null,
    isNotFound: (jobQuery.error as { status?: number } | null)?.status === 404,
    isClipsLoading: clipsQuery.isLoading,
    isClipsError: clipsQuery.isError && clips.length === 0,
    isLost,
    isReconnecting: isOpen && stream.health === SseConnectionHealth.RECONNECTING,
    activity: stream.activity,
    refresh: () => {
      reload();
      setConnectionKey((key) => key + 1);
    },
  };
}
