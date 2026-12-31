import { useCallback, useEffect, useRef, useState } from 'react';

import { API_BASE_URL, PROCESSED_STREAM_EVENT_ID_CACHE_LIMIT } from '@/constants';
import {
  FallbackFailureType,
  SseConnectionHealth,
  StreamEventType,
  VisibleProgressStageStatus,
} from '@/enums';
import { useTranslation } from '@/lib/i18n';
import type {
  FallbackAttemptInfo,
  LaneLiveText,
  LiveFlushStreamEvent,
  RouterProgressStageEvent,
  RouterStreamEvent,
  SseConnection,
  StreamLiveState,
  VisibleProgressStage,
} from '@/types';
import type { AnswerSegment } from '@/types/answer-segment.types';
import type { NarrationEntry } from '@/types/narration.types';
import { connectSse, isSimpleProgressStreamEvent, logger } from '@/utilities';
import { applyAnswerSegment } from '@/utilities/answer-segments.utility';
import { resolveChatStreamError } from '@/utilities/chat-stream-error.utility';
import { appendLaneDelta } from '@/utilities/lane-live-text.utility';
import { completePreamble } from '@/utilities/preamble-stage.utility';
import { createReplayGapDetector } from '@/utilities/replay-gap.utility';

/**
 * The chat SSE subscription.
 *
 * `replayPastEvents` decides whether the server replays its buffer on connect,
 * and getting it wrong is what produced the reported "200 then
 * net::ERR_ABORTED, over and over".
 *
 * The buffer holds the previous run's terminal `DONE` until the backend clears
 * it, which it does when the new run is accepted. But the client opens this
 * stream *before* the POST has left the browser, so on a fresh send the two
 * race and the client usually wins: it receives the old `DONE`, concludes the
 * run is over, drops the waiting flag, and thereby aborts the connection it
 * just opened — after which the recovery effect re-arms and the whole thing
 * repeats.
 *
 * A freshly-sent run has missed nothing, so it asks for no replay at all and
 * the race disappears. Replay is for what it was always for: catching up after
 * a reload while a run was already in flight.
 */
export function useChatStream(threadId: string, isActive: boolean, replayPastEvents = true) {
  const { t } = useTranslation();
  // Mirrors `t` so the connect effect below can read the current translator
  // without depending on its identity. `t`'s stability depends on an
  // RSC-supplied dictionary object; any layout re-render that hands down a
  // fresh one closed and reopened the stream for no reason connected to the
  // stream itself.
  const tRef = useRef(t);
  tRef.current = t;
  const [fallbackAttempts, setFallbackAttempts] = useState<FallbackAttemptInfo[]>([]);
  const [streamError, setStreamError] = useState<string | null>(null);
  // The backend code of the last stream error, so a credit refusal can become
  // the upgrade card instead of a bare line of text.
  const [streamErrorCode, setStreamErrorCode] = useState<string | null>(null);
  const [judgeEvaluating, setJudgeEvaluating] = useState(false);
  const [executingModel, setExecutingModel] = useState<string | null>(null);
  const [judgeModel, setJudgeModel] = useState<string | null>(null);
  const [progressStages, setProgressStages] = useState<VisibleProgressStage[]>([]);
  // The turn's narrated work log, in arrival order. Appended, never upserted:
  // every crawl page is its own line.
  const [narration, setNarration] = useState<NarrationEntry[]>([]);
  // What the model said between tool calls, one bubble each, until the stored message carries it.
  const [answerSegments, setAnswerSegments] = useState<AnswerSegment[]>([]);
  // The success path had no deterministic completion signal: the page waited
  // for a poll to happen to notice the assistant message, so a finished answer
  // could sit invisible until the user refreshed. DONE now stamps a value the
  // page can react to immediately, exactly as the error path already did.
  const [streamCompletedAt, setStreamCompletedAt] = useState<number | null>(null);
  // When the model's "I will search" reply was stored and the real answer started (ADR-227).
  const [searchContinuationAt, setSearchContinuationAt] = useState<number | null>(null);
  // When a reconnect came back with frames missing (ADR-287), so the page reloads from the server.
  const [replayGapAt, setReplayGapAt] = useState<number | null>(null);
  const [currentStageLabel, setCurrentStageLabel] = useState<string | null>(null);
  /**
   * What the client believes about the connection, shown to the user.
   *
   * A dead stream used to be completely silent: the answer simply never
   * arrived, and nothing on the page distinguished "still thinking" from "the
   * connection died four minutes ago".
   */
  const [connectionHealth, setConnectionHealth] = useState<SseConnectionHealth>(
    SseConnectionHealth.LIVE,
  );
  const [streamLive, setStreamLive] = useState<StreamLiveState>({
    content: '',
    reasoning: '',
    isStreaming: false,
  });
  const connectionRef = useRef<SseConnection | null>(null);
  /**
   * Whether this connection has delivered a terminal event.
   *
   * Without it, any clean close reads as "the run finished" — including the
   * one an ownership check produces on a transient database blip, which then
   * permanently downgraded the thread to REST polling.
   */
  const sawTerminalEventRef = useRef(false);
  // Content/reasoning arrive token-by-token; buffer in refs and flush to state
  // on the throttled METRICS events to avoid one React render per token.
  const contentRef = useRef('');
  const reasoningRef = useRef('');
  // A multi-model run's lanes, so their words are never interleaved in the one bubble.
  const laneTextRef = useRef<Map<string, LaneLiveText>>(new Map());
  // Pending frame for the coalesced content flush. CONTENT_DELTA fires per
  // token; painting each one would be a render per token, and painting none —
  // which is what happened before — means the answer appears in one lump
  // whenever an unrelated LIFECYCLE/METRICS/USAGE frame happens to arrive.
  const flushFrameRef = useRef<number | null>(null);
  const hasPendingFlushRef = useRef(false);
  // True once the live text has a hole: later deltas are ignored rather than glued onto it.
  const hasReplayGapRef = useRef(false);
  // Mirrors progressStages synchronously so upsertStage can read the
  // just-applied stage (for the sequence guard below) and decide whether to
  // touch currentStageLabel without depending on React's setState-updater
  // timing, which does not run synchronously inside the same call.
  const progressStagesRef = useRef<VisibleProgressStage[]>([]);
  // Bounded set of SSE frame `eventId`s already applied — guards against a
  // durable-journal replay/resume redelivering a frame verbatim. Order is
  // insertion order (native Set semantics), so the oldest id is evicted once
  // the cache exceeds its cap.
  const processedEventIdsRef = useRef<Set<string>>(new Set());

  const resetStream = useCallback((): void => {
    setFallbackAttempts([]);
    setStreamCompletedAt(null);
    setSearchContinuationAt(null);
    setReplayGapAt(null);
    hasReplayGapRef.current = false;
    setStreamError(null);
    setStreamErrorCode(null);
    setJudgeEvaluating(false);
    setExecutingModel(null);
    setJudgeModel(null);
    setProgressStages([]);
    setNarration([]);
    setAnswerSegments([]);
    setCurrentStageLabel(null);
    contentRef.current = '';
    reasoningRef.current = '';
    laneTextRef.current = new Map();
    hasPendingFlushRef.current = false;
    progressStagesRef.current = [];
    processedEventIdsRef.current = new Set();
    setStreamLive({ content: '', reasoning: '', isStreaming: false });
  }, []);

  // `event` is null for a content-only repaint: the text grew, nothing else
  // about the stream changed, so every other field keeps its previous value.
  const flushLive = useCallback(
    (event: LiveFlushStreamEvent | null, isStreaming: boolean): void => {
      setStreamLive((prev) => ({
        content: contentRef.current,
        reasoning: reasoningRef.current,
        reasoningVisibility: event?.reasoningVisibility ?? prev.reasoningVisibility,
        stage: event?.stage ?? prev.stage,
        metrics: event?.metrics ?? prev.metrics,
        usage: event?.usage ?? prev.usage,
        isStreaming,
        ...(hasReplayGapRef.current ? { isIncomplete: true } : {}),
      }));
    },
    [],
  );

  /**
   * Paints whatever has accumulated, at most once per animation frame.
   *
   * CONTENT_DELTA used to append to contentRef and stop there, so the text a
   * model streamed was invisible until some other frame type triggered a
   * flush. One frame is the right granularity: the browser cannot show more
   * than one paint per frame anyway, so this is the smoothest update possible
   * without wasting renders.
   */
  const scheduleLiveFlush = useCallback((): void => {
    hasPendingFlushRef.current = true;
    if (flushFrameRef.current !== null) {
      return;
    }
    flushFrameRef.current = globalThis.requestAnimationFrame(() => {
      flushFrameRef.current = null;
      if (hasPendingFlushRef.current) {
        hasPendingFlushRef.current = false;
        flushLive(null, true);
      }
    });
  }, [flushLive]);

  // A terminal frame must paint NOW, not next frame: cancelling first stops a
  // queued in-progress flush from landing after it and re-marking the stream
  // as still streaming.
  const cancelScheduledFlush = useCallback((): void => {
    if (flushFrameRef.current !== null) {
      globalThis.cancelAnimationFrame(flushFrameRef.current);
      flushFrameRef.current = null;
    }
    hasPendingFlushRef.current = false;
  }, []);

  // Text with a hole in it is not the answer: take it off screen until the stored one arrives.
  const dropIncompleteText = useCallback((): void => {
    cancelScheduledFlush();
    hasReplayGapRef.current = true;
    contentRef.current = '';
    reasoningRef.current = '';
    laneTextRef.current = new Map();
    setAnswerSegments([]);
    flushLive(null, true);
    setReplayGapAt(Date.now());
  }, [cancelScheduledFlush, flushLive]);

  const settleActiveStages = useCallback((): void => {
    const next = progressStagesRef.current.map((stage) =>
      stage.status === VisibleProgressStageStatus.ACTIVE
        ? { ...stage, status: VisibleProgressStageStatus.COMPLETED }
        : stage,
    );
    progressStagesRef.current = next;
    setProgressStages(next);
  }, []);

  // "Request accepted" and "Model selected" get no closing frame: the first words close them.
  const settlePreambleStages = useCallback((): void => {
    const next = completePreamble(progressStagesRef.current);
    if (next === progressStagesRef.current) {
      return;
    }
    progressStagesRef.current = next;
    setProgressStages(next);
    setCurrentStageLabel(null);
  }, []);

  // Records a newly seen SSE frame eventId, evicting the oldest tracked id
  // once the bounded cache is full.
  const rememberProcessedEventId = useCallback((eventId: string): void => {
    processedEventIdsRef.current.add(eventId);
    if (processedEventIdsRef.current.size > PROCESSED_STREAM_EVENT_ID_CACHE_LIMIT) {
      const oldest = processedEventIdsRef.current.values().next().value;
      if (oldest !== undefined) {
        processedEventIdsRef.current.delete(oldest);
      }
    }
  }, []);

  const upsertStage = useCallback(
    (event: RouterProgressStageEvent, status: VisibleProgressStage['status']) => {
      const actorKey = event.model ?? event.actorName ?? event.provider ?? event.type;
      const stageId = event.stageId ?? `${event.type}:${actorKey}`;
      const nextStage: VisibleProgressStage = {
        id: stageId,
        type: event.type,
        label: event.label ?? event.type,
        description: event.description,
        actorType: event.actorType,
        actorName: event.actorName,
        provider: event.provider,
        model: event.model,
        status,
        timestamp: Date.now(),
        sequence: event.sequence,
        createdAt: event.createdAt,
      };

      const prev = progressStagesRef.current;
      const existingIndex = prev.findIndex((stage) => stage.id === stageId);

      if (existingIndex === -1) {
        const next = [...completePreamble(prev), nextStage];
        progressStagesRef.current = next;
        setProgressStages(next);
        setCurrentStageLabel(nextStage.label);
        return;
      }

      const existingStage = prev[existingIndex];
      const isStaleFrame =
        existingStage !== undefined &&
        nextStage.sequence !== undefined &&
        existingStage.sequence !== undefined &&
        nextStage.sequence < existingStage.sequence;

      if (isStaleFrame) {
        // A reordered or retried SSE frame arrived behind one already
        // applied for this stage (network reorder, a retry, a duplicate
        // publish) — drop it instead of letting it regress status (e.g.
        // COMPLETED -> ACTIVE) or overwrite a newer label/description.
        return;
      }

      const next = [...prev];
      next[existingIndex] = nextStage;
      progressStagesRef.current = next;
      setProgressStages(next);
      setCurrentStageLabel(nextStage.label);
    },
    [],
  );

  useEffect(() => {
    if (!isActive || !threadId) {
      return;
    }

    resetStream();

    // `replay=false` is a supported query on the stream endpoint; omitting it
    // means replay=true.
    const url = replayPastEvents
      ? `${API_BASE_URL}/chat-messages/stream/${threadId}`
      : `${API_BASE_URL}/chat-messages/stream/${threadId}?replay=false`;

    logger.debug({
      component: 'chat',
      action: 'sse-connect',
      message: 'Connecting to SSE stream',
      details: { threadId, replay: replayPastEvents },
    });

    // Reset per-connection: a terminal event belongs to the run that produced
    // it, and this ref is what tells a clean close whether the run is over.
    sawTerminalEventRef.current = false;
    const isReplayGap = createReplayGapDetector();

    const connection = connectSse(url, {
      shouldReconnectAfterClose: () => !sawTerminalEventRef.current,
      onHealthChange: setConnectionHealth,
      onMessage: (data: string) => {
        try {
          const parsed = JSON.parse(data) as RouterStreamEvent;

          if (parsed.eventId !== undefined) {
            if (processedEventIdsRef.current.has(parsed.eventId)) {
              // Verbatim redelivery of a frame already applied (e.g. a
              // durable-journal replay/resume) — skip it rather than
              // re-running side effects (fallback list growth, stage
              // upserts) a second time.
              return;
            }
            rememberProcessedEventId(parsed.eventId);
          }

          const lostFrames = isReplayGap(parsed);
          if (parsed.type === StreamEventType.REPLAY_TRUNCATED) {
            if (lostFrames) {
              logger.warn({
                component: 'chat',
                action: 'sse-replay-gap',
                message: 'Replay is missing frames, waiting for the stored answer',
                details: { threadId },
              });
              dropIncompleteText();
            }
            return;
          }

          if (parsed.type === StreamEventType.REQUEST_ACCEPTED) {
            // A new run, or a redelivered one that will send its bubbles again.
            setAnswerSegments([]);
            if (hasReplayGapRef.current) {
              // Its text arrives from the first word.
              hasReplayGapRef.current = false;
              flushLive(null, true);
            }
          }

          if (isSimpleProgressStreamEvent(parsed)) {
            upsertStage(parsed, parsed.status ?? VisibleProgressStageStatus.ACTIVE);
          }

          if (parsed.type === StreamEventType.NARRATION) {
            const entry = parsed.narration;
            if (entry !== undefined) {
              setNarration((prev) =>
                prev.some((line) => line.id === entry.id) ? prev : [...prev, entry],
              );
            }
            return;
          }

          if (parsed.type === StreamEventType.ASSISTANT_SEGMENT) {
            // This round's streamed words are the bubble now, so they leave the live text.
            cancelScheduledFlush();
            contentRef.current = '';
            laneTextRef.current = new Map();
            flushLive(null, true);
            setAnswerSegments((prev) => applyAnswerSegment(prev, parsed.segment));
            return;
          }

          if (
            parsed.type === StreamEventType.CONTENT_DELTA ||
            parsed.type === StreamEventType.REASONING_DELTA
          ) {
            settlePreambleStages();
          }

          if (parsed.type === StreamEventType.CONTENT_DELTA && !hasReplayGapRef.current) {
            contentRef.current =
              parsed.laneId === undefined
                ? contentRef.current + (parsed.delta ?? '')
                : appendLaneDelta(
                    laneTextRef.current,
                    { ...parsed, laneId: parsed.laneId },
                    'content',
                    parsed.delta ?? '',
                  );
            scheduleLiveFlush();
          }

          if (parsed.type === StreamEventType.REASONING_DELTA && !hasReplayGapRef.current) {
            reasoningRef.current =
              parsed.laneId === undefined
                ? reasoningRef.current + (parsed.reasoningDelta ?? '')
                : appendLaneDelta(
                    laneTextRef.current,
                    { ...parsed, laneId: parsed.laneId },
                    'reasoning',
                    parsed.reasoningDelta ?? '',
                  );
            flushLive(parsed, true);
          }

          if (
            parsed.type === StreamEventType.LIFECYCLE ||
            parsed.type === StreamEventType.METRICS ||
            parsed.type === StreamEventType.USAGE
          ) {
            flushLive(parsed, true);
          }

          if (parsed.type === StreamEventType.FALLBACK_ATTEMPT) {
            logger.warn({
              component: 'chat',
              action: 'fallback-attempt',
              message: 'Provider fallback triggered',
              details: {
                threadId,
                failedProvider: parsed.failedProvider,
                nextProvider: parsed.nextProvider,
              },
            });
            const errorText = parsed.error ?? 'Unknown error';
            const attempt: FallbackAttemptInfo = {
              failedProvider: parsed.failedProvider ?? 'unknown',
              failedModel: parsed.failedModel ?? 'unknown',
              error: errorText,
              attempt: parsed.attempt ?? 0,
              totalCandidates: parsed.totalCandidates ?? 0,
              nextProvider: parsed.nextProvider,
              nextModel: parsed.nextModel,
              timestamp: Date.now(),
              failureType: errorText.startsWith('Weak response')
                ? FallbackFailureType.QUALITY
                : FallbackFailureType.ERROR,
            };
            setFallbackAttempts((prev) => [...prev, attempt]);
            // The next model starts the turn over; the failed one's words and bubbles are not its answer.
            cancelScheduledFlush();
            contentRef.current = '';
            reasoningRef.current = '';
            laneTextRef.current = new Map();
            flushLive(null, true);
            setAnswerSegments([]);
            upsertStage(parsed, VisibleProgressStageStatus.ACTIVE);
          }

          if (parsed.type === StreamEventType.PROVIDER_SELECTED) {
            const label =
              parsed.provider && parsed.model ? `${parsed.provider} / ${parsed.model}` : null;
            setExecutingModel(label);
          }

          if (parsed.type === StreamEventType.JUDGE_EVALUATING) {
            logger.info({
              component: 'chat',
              action: 'judge-evaluating',
              message: 'Judge-referee pipeline started',
              details: { threadId, criticModel: parsed.criticModel, judgeModel: parsed.judgeModel },
            });
            setJudgeEvaluating(true);
            if (parsed.judgeModel) {
              setJudgeModel(parsed.judgeModel);
            }
            upsertStage(parsed, VisibleProgressStageStatus.ACTIVE);
          }

          if (parsed.type === StreamEventType.SEARCH_CONTINUATION) {
            // The promise is now a stored message; the answer streams fresh after the search.
            cancelScheduledFlush();
            contentRef.current = '';
            reasoningRef.current = '';
            laneTextRef.current = new Map();
            hasReplayGapRef.current = false;
            setAnswerSegments([]);
            flushLive(null, true);
            setSearchContinuationAt(Date.now());
          }

          if (parsed.type === StreamEventType.DONE) {
            sawTerminalEventRef.current = true;
            cancelScheduledFlush();
            setJudgeEvaluating(false);
            setExecutingModel(null);
            setJudgeModel(null);
            flushLive(parsed, false);
            upsertStage(parsed, VisibleProgressStageStatus.COMPLETED);
            settleActiveStages();
            setStreamCompletedAt(Date.now());
          }

          if (parsed.type === StreamEventType.ERROR) {
            sawTerminalEventRef.current = true;
            cancelScheduledFlush();
            const localizedError = resolveChatStreamError(parsed, tRef.current);
            logger.error({
              component: 'chat',
              action: 'stream-error',
              message: 'Stream error received',
              details: {
                threadId,
                code: parsed.code,
                messageKey: parsed.messageKey,
              },
            });
            setStreamError(localizedError);
            setStreamErrorCode(parsed.code ?? null);
            flushLive(parsed, false);
            upsertStage(
              { ...parsed, description: localizedError },
              VisibleProgressStageStatus.ERROR,
            );
            settleActiveStages();
          }
        } catch {
          // Ignore parse errors from SSE heartbeats
        }
      },
      onError: () => {
        logger.warn({
          component: 'chat',
          action: 'sse-connection-error',
          message: 'SSE connection error, falling back to polling',
          details: { threadId },
        });
      },
    });

    connectionRef.current = connection;

    return () => {
      cancelScheduledFlush();
      connection.close();
      connectionRef.current = null;
    };
  }, [
    threadId,
    isActive,
    replayPastEvents,
    resetStream,
    upsertStage,
    flushLive,
    scheduleLiveFlush,
    cancelScheduledFlush,
    dropIncompleteText,
    settleActiveStages,
    settlePreambleStages,
    rememberProcessedEventId,
  ]);

  return {
    fallbackAttempts,
    streamCompletedAt,
    searchContinuationAt,
    replayGapAt,
    streamError,
    streamErrorCode,
    judgeEvaluating,
    executingModel,
    judgeModel,
    progressStages,
    narration,
    answerSegments,
    currentStageLabel,
    streamLive,
    connectionHealth,
    resetStream,
  };
}
