import { useCallback, useEffect, useRef, useState } from 'react';

import { API_BASE_URL } from '@/constants';
import { StreamEventType } from '@/enums';
import type { LaneStreamMap, SseConnection, StreamEvent } from '@/types';
import type { NarrationEntry } from '@/types/narration.types';
import { connectSse } from '@/utilities';
import { appendNarrationEntry } from '@/utilities/narration.utility';
import { createReplayGapDetector, markLanesIncomplete } from '@/utilities/replay-gap.utility';

// Subscribes to the compare thread's SSE channel and demultiplexes lane events
// (those carrying a laneId) into per-model live state keyed by `provider:model`.
// Content/reasoning are ref-buffered and flushed on lifecycle/metrics events; a
// lane's work-log line (reading a big file in parts, ADR-231) flushes at once.
export function useParallelStream(threadId: string | undefined, isActive: boolean) {
  const [lanes, setLanes] = useState<LaneStreamMap>({});
  const contentRefs = useRef<Record<string, string>>({});
  const reasoningRefs = useRef<Record<string, string>>({});
  const narrationRefs = useRef<Record<string, NarrationEntry[]>>({});
  const connectionRef = useRef<SseConnection | null>(null);
  // True once a reconnect came back with frames missing (ADR-287): no lane's live text is whole.
  const hasReplayGapRef = useRef(false);

  const reset = useCallback((): void => {
    contentRefs.current = {};
    reasoningRefs.current = {};
    narrationRefs.current = {};
    hasReplayGapRef.current = false;
    setLanes({});
  }, []);

  const dropIncompleteText = useCallback((): void => {
    hasReplayGapRef.current = true;
    contentRefs.current = {};
    reasoningRefs.current = {};
    setLanes(markLanesIncomplete);
  }, []);

  const handleEvent = useCallback((event: StreamEvent): void => {
    if (event.type === StreamEventType.REQUEST_ACCEPTED) {
      hasReplayGapRef.current = false;
    }
    if (event.laneId === undefined) {
      return;
    }
    const key = `${event.provider ?? ''}:${event.model ?? ''}`;
    const isIncomplete = hasReplayGapRef.current;
    if (event.type === StreamEventType.CONTENT_DELTA && !isIncomplete) {
      contentRefs.current[key] = (contentRefs.current[key] ?? '') + (event.delta ?? '');
    }
    if (event.type === StreamEventType.REASONING_DELTA && !isIncomplete) {
      reasoningRefs.current[key] =
        (reasoningRefs.current[key] ?? '') + (event.reasoningDelta ?? '');
    }
    if (event.type === StreamEventType.NARRATION) {
      narrationRefs.current[key] = appendNarrationEntry(
        narrationRefs.current[key] ?? [],
        event.narration,
      );
    }
    const isFlushEvent =
      event.type === StreamEventType.LIFECYCLE ||
      event.type === StreamEventType.METRICS ||
      event.type === StreamEventType.REASONING_DELTA ||
      event.type === StreamEventType.NARRATION ||
      event.type === StreamEventType.USAGE ||
      event.type === StreamEventType.ERROR;
    if (!isFlushEvent) {
      return;
    }
    const streaming = event.type !== StreamEventType.ERROR;
    setLanes((prev) => ({
      ...prev,
      [key]: {
        provider: event.provider ?? '',
        model: event.model ?? '',
        content: contentRefs.current[key] ?? '',
        reasoning: reasoningRefs.current[key] ?? '',
        narration: narrationRefs.current[key] ?? [],
        reasoningVisibility: event.reasoningVisibility ?? prev[key]?.reasoningVisibility,
        stage: event.stage ?? prev[key]?.stage,
        metrics: event.metrics ?? prev[key]?.metrics,
        usage: event.usage ?? prev[key]?.usage,
        isStreaming: streaming,
        ...(isIncomplete ? { isIncomplete: true } : {}),
      },
    }));
  }, []);

  useEffect(() => {
    if (!isActive || threadId === undefined || threadId.length === 0) {
      return;
    }
    reset();
    const isReplayGap = createReplayGapDetector();
    const connection = connectSse(`${API_BASE_URL}/chat-messages/stream/${threadId}`, {
      onMessage: (data: string) => {
        try {
          const event = JSON.parse(data) as StreamEvent;
          if (isReplayGap(event)) {
            dropIncompleteText();
            return;
          }
          handleEvent(event);
        } catch {
          // ignore non-JSON heartbeats
        }
      },
      onError: () => undefined,
    });
    connectionRef.current = connection;
    return () => {
      connection.close();
      connectionRef.current = null;
    };
  }, [threadId, isActive, reset, handleEvent, dropIncompleteText]);

  return { lanes, reset };
}
