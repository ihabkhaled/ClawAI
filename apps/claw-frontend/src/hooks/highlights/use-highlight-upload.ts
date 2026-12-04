'use client';

import { HighlightUploadStatus, type HighlightUploadView } from '@claw/shared-types';
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  HIGHLIGHT_UPLOAD_CHUNK_RETRIES,
  HIGHLIGHT_UPLOAD_POLL_MS,
  HIGHLIGHT_UPLOAD_REFRESH_EARLY_MS,
  HIGHLIGHT_UPLOAD_REFRESH_MIN_MS,
} from '@/constants/highlight-upload.constants';
import { HighlightUploadPhase } from '@/enums/highlight.enum';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import type {
  HighlightUploadLimits,
  UseHighlightUploadInput,
  UseHighlightUploadResult,
} from '@/types/highlight-upload.types';
import type { UploadProgressSnapshot } from '@/types/upload-progress.types';
import {
  computeBackoffMs,
  computeChunkRange,
  computeUploadProgress,
  sleep,
  throwIfUploadAborted,
} from '@/utilities/chunked-upload.utility';
import { highlightErrorCodeOf } from '@/utilities/highlight-format.utility';
import {
  formatHighlightUploadBytes,
  highlightUploadErrorFromCall,
  highlightUploadErrorMessage,
  highlightUploadExtension,
  highlightUploadPollMax,
  isHighlightUploadRefusal,
  readHighlightUploadSession,
  writeHighlightUploadSession,
} from '@/utilities/highlight-upload.utility';

/**
 * Sends a video file in parts (ADR-254). The browser asks the server to make room, sends raw parts of
 * the size the server names, completes, and waits for the check; a part that fails is tried again
 * (bounded, with backoff) and a stopped upload resumes from the first part the server does not hold.
 * The file name stays in this hook: it is shown to its owner and never sent anywhere.
 */
export function useHighlightUpload(input: UseHighlightUploadInput): UseHighlightUploadResult {
  const { configuredMaxBytes, configuredMaxSeconds, t } = input;
  const [phase, setPhase] = useState(HighlightUploadPhase.IDLE);
  const [probe, setProbe] = useState<UseHighlightUploadResult['probe']>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<UploadProgressSnapshot | null>(null);
  const [limits, setLimits] = useState<HighlightUploadLimits>({ maxSeconds: null, maxBytes: null });
  const [file, setFile] = useState<File | null>(null);
  const [canRetry, setCanRetry] = useState(false);
  const uploadId = useRef<string | null>(null);
  /** The upload belongs to a failed job, kept for its Retry: this page must never cancel it. */
  const isKept = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const maxSeconds = limits.maxSeconds ?? configuredMaxSeconds;

  const forget = useCallback((): void => {
    uploadId.current = null;
    isKept.current = false;
    writeHighlightUploadSession(null);
  }, []);

  /** Stops the sending and asks the server to drop what it holds. Never throws. */
  const drop = useCallback((): void => {
    controller.current?.abort();
    controller.current = null;
    const id = isKept.current ? null : uploadId.current;
    forget();
    if (id !== null) {
      highlightRepository.cancelUpload(id).catch(() => undefined);
    }
  }, [forget]);

  // An upload left by an earlier page load cannot be resumed (its file is gone): drop it.
  useEffect(() => {
    const stale = readHighlightUploadSession();
    if (stale !== null) {
      writeHighlightUploadSession(null);
      highlightRepository.cancelUpload(stale).catch(() => undefined);
    }
    return drop;
  }, [drop]);

  const sendPart = useCallback(
    async (id: string, blob: Blob, index: number, signal: AbortSignal): Promise<void> => {
      let last: unknown;
      for (let attempt = 1; attempt <= HIGHLIGHT_UPLOAD_CHUNK_RETRIES; attempt += 1) {
        throwIfUploadAborted(signal);
        try {
          await highlightRepository.sendUploadChunk(id, index, blob, signal);
          return;
        } catch (failure) {
          last = failure;
          throwIfUploadAborted(signal);
          // A refusal by the server (wrong part, closed upload) will not change by asking again.
          if (highlightErrorCodeOf(failure) !== null) {
            throw failure;
          }
          if (attempt < HIGHLIGHT_UPLOAD_CHUNK_RETRIES) {
            await sleep(computeBackoffMs(attempt));
          }
        }
      }
      throw last;
    },
    [],
  );

  const waitForCheck = useCallback(
    async (id: string, sizeBytes: number, signal: AbortSignal): Promise<HighlightUploadView> => {
      const pollMax = highlightUploadPollMax(sizeBytes);
      for (let poll = 0; poll < pollMax; poll += 1) {
        throwIfUploadAborted(signal);
        const view = await highlightRepository.getUpload(id, signal);
        if (view.status !== HighlightUploadStatus.VALIDATING) {
          return view;
        }
        await sleep(HIGHLIGHT_UPLOAD_POLL_MS);
      }
      throw new Error('The check took too long');
    },
    [],
  );

  const send = useCallback(
    async (chosen: File, signal: AbortSignal): Promise<HighlightUploadView> => {
      const extension = highlightUploadExtension(chosen.name) ?? 'mp4';
      let view: HighlightUploadView;
      if (uploadId.current === null) {
        const created = await highlightRepository.createUpload(
          { sizeBytes: chosen.size, extension },
          { signal },
        );
        uploadId.current = created.id;
        writeHighlightUploadSession(created.id);
        setLimits({ maxSeconds: created.maxSourceSeconds, maxBytes: created.maxUploadBytes });
        view = created;
      } else {
        view = await highlightRepository.getUpload(uploadId.current, signal);
      }
      const id = view.id;
      setPhase(HighlightUploadPhase.UPLOADING);
      // The panel draws progress only once there is some: show 0% while the first part is on its way.
      setProgress(
        computeUploadProgress({ bytesUploaded: 0, totalBytes: chosen.size, elapsedMs: 0 }),
      );
      const held = new Set(view.receivedChunks);
      const startedAt = Date.now();
      let sent = 0;
      for (let index = 0; index < view.totalChunks; index += 1) {
        const { start, end } = computeChunkRange(index, chosen.size, view.chunkBytes);
        if (!held.has(index)) {
          await sendPart(id, chosen.slice(start, end), index, signal);
        }
        sent += end - start;
        setProgress(
          computeUploadProgress({
            bytesUploaded: sent,
            totalBytes: chosen.size,
            elapsedMs: Date.now() - startedAt,
          }),
        );
      }
      setPhase(HighlightUploadPhase.CHECKING);
      throwIfUploadAborted(signal);
      const completed = await highlightRepository.completeUpload(id, signal);
      return completed.status === HighlightUploadStatus.VALIDATING
        ? waitForCheck(id, chosen.size, signal)
        : completed;
    },
    [sendPart, waitForCheck],
  );

  const run = useCallback(
    async (chosen: File): Promise<void> => {
      controller.current?.abort();
      const own = new AbortController();
      controller.current = own;
      setError(null);
      setCanRetry(false);
      setPhase(HighlightUploadPhase.STARTING);
      try {
        const view = await send(chosen, own.signal);
        if (view.status === HighlightUploadStatus.READY && view.source !== null) {
          setProbe(view.source);
          setPhase(HighlightUploadPhase.READY);
          return;
        }
        const code = view.errorCode;
        forget();
        setError(highlightUploadErrorMessage(code, t, maxSeconds));
        setPhase(HighlightUploadPhase.FAILED);
      } catch (failure) {
        if (own.signal.aborted) {
          return;
        }
        const code = highlightErrorCodeOf(failure);
        // Unknown to the server (expired, removed) or refused for good: the next try starts afresh.
        if (isHighlightUploadRefusal(code) || code === 'HIGHLIGHT_NOT_FOUND') {
          forget();
        }
        setCanRetry(!isHighlightUploadRefusal(code));
        setError(highlightUploadErrorFromCall(failure, t, maxSeconds));
        setPhase(HighlightUploadPhase.FAILED);
      }
    },
    [forget, maxSeconds, send, t],
  );

  // The source token lasts 10 minutes. While the checked file waits, a fresh one is asked for a minute
  // before the old one ends (each ask schedules the next only when it got one: never an endless loop).
  const expiresAt = probe?.expiresAt ?? null;
  useEffect(() => {
    const id = uploadId.current;
    if (phase !== HighlightUploadPhase.READY || expiresAt === null || id === null) {
      return undefined;
    }
    const wait = Math.max(
      HIGHLIGHT_UPLOAD_REFRESH_MIN_MS,
      Date.parse(expiresAt) - Date.now() - HIGHLIGHT_UPLOAD_REFRESH_EARLY_MS,
    );
    const timer = window.setTimeout(() => {
      highlightRepository
        .getUpload(id)
        .then((view) => {
          if (view.status === HighlightUploadStatus.READY && view.source !== null) {
            setProbe(view.source);
            return;
          }
          forget();
          setProbe(null);
          setError(t('highlights.upload.errors.expired'));
          setPhase(HighlightUploadPhase.FAILED);
        })
        .catch(() => {
          forget();
          setProbe(null);
          setError(t('highlights.upload.errors.expired'));
          setPhase(HighlightUploadPhase.FAILED);
        });
    }, wait);
    return () => window.clearTimeout(timer);
  }, [phase, expiresAt, forget, t]);

  const choose = useCallback(
    (chosen: File): void => {
      drop();
      setProbe(null);
      setProgress(null);
      setCanRetry(false);
      setFile(chosen);
      if (highlightUploadExtension(chosen.name) === null || chosen.size === 0) {
        setError(t('highlights.upload.errors.wrongType'));
        setPhase(HighlightUploadPhase.FAILED);
        return;
      }
      if (configuredMaxBytes !== null && chosen.size > configuredMaxBytes) {
        setError(
          t('highlights.upload.errors.fileTooBig', {
            size: formatHighlightUploadBytes(chosen.size),
            max: formatHighlightUploadBytes(configuredMaxBytes),
          }),
        );
        setPhase(HighlightUploadPhase.FAILED);
        return;
      }
      void run(chosen);
    },
    [configuredMaxBytes, drop, run, t],
  );

  const retry = useCallback((): void => {
    if (file !== null) {
      void run(file);
    }
  }, [file, run]);

  const cancel = useCallback((): void => {
    drop();
    setPhase(HighlightUploadPhase.IDLE);
    setProgress(null);
    setError(null);
  }, [drop]);

  const reset = useCallback((): void => {
    drop();
    setFile(null);
    setCanRetry(false);
    setProbe(null);
    setProgress(null);
    setError(null);
    setPhase(HighlightUploadPhase.IDLE);
  }, [drop]);

  const adopt = useCallback(
    (view: HighlightUploadView): void => {
      drop();
      uploadId.current = view.id;
      isKept.current = true;
      setFile(null);
      setProgress(null);
      setError(null);
      setCanRetry(false);
      setProbe(view.source);
      setPhase(HighlightUploadPhase.READY);
    },
    [drop],
  );

  // A job made from this file owns it now: leaving the page must not ask to cancel it.
  const markUsed = useCallback(
    (probeToken: string): void => {
      if (probe?.probeToken === probeToken) {
        forget();
      }
    },
    [probe, forget],
  );

  return {
    phase,
    probe,
    fileName: file?.name ?? null,
    fileBytes: file?.size ?? null,
    progress,
    error,
    canRetry,
    maxSourceSeconds: maxSeconds,
    maxUploadBytes: limits.maxBytes ?? configuredMaxBytes,
    choose,
    adopt,
    retry,
    cancel,
    reset,
    markUsed,
  };
}
