import { API_BASE_URL } from '@/constants';
import {
  FILE_STATUS_MAX_ERRORS,
  FILE_STATUS_MAX_WAIT_MS,
  FILE_STATUS_POLL_MAX_MS,
  FILE_STATUS_POLL_MS,
  FILE_STREAM_MAX_ATTEMPTS,
} from '@/constants/file-card.constants';
import { FileWatchProblem } from '@/enums/file-watch-problem.enum';
import { fileGenerationRepository } from '@/repositories/file-generation/file-generation.repository';
import type { SseConnection } from '@/types/chat.types';
import type { FileCardGeneration, FileWatchHandlers } from '@/types/file-card.types';
import type { FileGenerationEventPayload } from '@/types/file-generation.types';

import { isTerminalFileStatus } from './file-generation.utility';
import { logger } from './logger.utility';
import { connectSse } from './sse.utility';

/**
 * Watches one job: live stream first, bounded polling when the stream is gone, and a hard deadline
 * so a job stuck in the queue never spins forever. Returns the function that stops everything.
 */
export function watchFileGeneration(
  generationId: string,
  { onGeneration, onEvent, onProblem }: FileWatchHandlers,
): () => void {
  let cancelled = false;
  let done = false;
  let polling = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stream: SseConnection | undefined;

  const stop = (): void => {
    done = true;
    clearTimeout(timer);
    clearTimeout(deadline);
    stream?.close();
  };
  const fail = (problem: FileWatchProblem): void => {
    stop();
    onProblem(problem);
  };
  const deadline = setTimeout(() => fail(FileWatchProblem.STALLED), FILE_STATUS_MAX_WAIT_MS);

  /** True when there is nothing left to watch. */
  const accept = (generation: FileCardGeneration): boolean => {
    if (cancelled || done) {
      return true;
    }
    onGeneration(generation);
    if (isTerminalFileStatus(generation.status)) {
      stop();
    }
    return done;
  };

  const poll = (errors: number, delay: number): void => {
    void fileGenerationRepository
      .getById(generationId)
      .then((generation) => {
        if (!accept(generation)) {
          const next = Math.min(delay * 1.5, FILE_STATUS_POLL_MAX_MS);
          timer = setTimeout(() => poll(0, next), delay);
        }
      })
      .catch((error: unknown) => {
        if (cancelled || done) {
          return;
        }
        if (typeof error === 'object' && error !== null && Reflect.get(error, 'status') === 404) {
          fail(FileWatchProblem.UNAVAILABLE);
        } else if (errors + 1 >= FILE_STATUS_MAX_ERRORS) {
          fail(FileWatchProblem.STALLED);
        } else {
          timer = setTimeout(() => poll(errors + 1, delay), delay);
        }
      });
  };

  const fallBackToPolling = (): void => {
    if (cancelled || done || polling) {
      return;
    }
    polling = true;
    stream?.close();
    logger.warn({
      component: 'chat',
      action: 'file-gen-poll',
      message: 'File generation stream unavailable, polling',
      details: { generationId },
    });
    poll(0, FILE_STATUS_POLL_MS);
  };

  const onMessage = (data: string): void => {
    let payload: FileGenerationEventPayload;
    try {
      payload = JSON.parse(data) as FileGenerationEventPayload;
    } catch {
      return;
    }
    // Heartbeats carry no status.
    if (cancelled || done || typeof payload.status !== 'string') {
      return;
    }
    onEvent(payload);
    if (isTerminalFileStatus(payload.status)) {
      stop();
      void fileGenerationRepository
        .getById(generationId)
        .then((generation) => {
          if (!cancelled) {
            onGeneration(generation);
          }
        })
        .catch(() => undefined);
    }
  };

  void fileGenerationRepository
    .getById(generationId)
    .then((generation) => {
      if (accept(generation)) {
        return;
      }
      // Authenticated stream: the events route answers only the owner.
      stream = connectSse(
        `${API_BASE_URL}/file-generations/${generationId}/events`,
        { onMessage, onError: fallBackToPolling, shouldReconnectAfterClose: () => !done },
        { maxAttempts: FILE_STREAM_MAX_ATTEMPTS },
      );
    })
    .catch(fallBackToPolling);

  return (): void => {
    cancelled = true;
    stop();
  };
}
