import { HighlightEventType } from '@claw/shared-types';
import type { HighlightActivityData, HighlightJobDetail } from '@claw/shared-types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { API_BASE_URL } from '@/constants/api.constants';
import {
  HIGHLIGHT_ACTIVITY_LIMIT,
  HIGHLIGHT_API,
  HIGHLIGHT_SSE_OPTIONS,
} from '@/constants/highlight.constants';
import type { SseConnectionHealth } from '@/enums/sse-connection-health.enum';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { HighlightStreamState } from '@/types/highlight.types';
import {
  applyHighlightEventToJob,
  changesHighlightClips,
  isFreshHighlightEvent,
  isHighlightEndEvent,
  parseHighlightStreamEvent,
} from '@/utilities/highlight-stream.utility';
import { connectSse } from '@/utilities/sse.utility';

/**
 * `GET /highlights/jobs/:id/stream` through `connectSse` (bearer header, Last-Event-ID, jittered
 * back-off). Frames are written into the job's query cache. `enabled` turns false once nothing can
 * change any more, which closes the connection; a new `connectionKey` opens a fresh one.
 */
export function useHighlightJobStream(
  jobId: string,
  enabled: boolean,
  connectionKey: number,
): HighlightStreamState {
  const client = useQueryClient();
  const [health, setHealth] = useState<SseConnectionHealth | null>(null);
  const [activity, setActivity] = useState<HighlightActivityData[]>([]);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    let lastSeq = -1;
    setHealth(null);
    const connection = connectSse(
      `${API_BASE_URL}${HIGHLIGHT_API.JOB_STREAM(jobId)}`,
      {
        onMessage: (raw) => {
          const event = parseHighlightStreamEvent(raw, jobId);
          if (event === null || !isFreshHighlightEvent(event, lastSeq)) {
            return;
          }
          lastSeq = event.seq;
          client.setQueryData<HighlightJobDetail>(queryKeys.highlights.job(jobId), (job) =>
            applyHighlightEventToJob(job, event),
          );
          if (event.type === HighlightEventType.ACTIVITY) {
            setActivity((items) => [...items, event.data].slice(-HIGHLIGHT_ACTIVITY_LIMIT));
          }
          // The status frame carries no deadline: an ended job is read again to learn it.
          if (isHighlightEndEvent(event)) {
            void client.invalidateQueries({ queryKey: queryKeys.highlights.job(jobId) });
          }
          if (changesHighlightClips(event)) {
            void client.invalidateQueries({ queryKey: queryKeys.highlights.clips(jobId) });
          }
        },
        onError: (error) => console.warn('Highlight job stream error', error),
        onHealthChange: setHealth,
      },
      HIGHLIGHT_SSE_OPTIONS,
    );
    return (): void => connection.close();
  }, [client, connectionKey, enabled, jobId]);

  return { health, activity };
}
