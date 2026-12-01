import type { Response } from 'express';

import type { HighlightReplyDelivery } from '../types/highlight-gateway.types';

/**
 * The abort signal of a paid call made for the worker. The caller hanging up does not abort it on its
 * own: the call goes on, is recorded, and the repeat replays it, so a lost response is never paid
 * twice. It is aborted only when the caller hung up because the job is stopping.
 */
export function highlightWorkerCallSignal(
  response: Pick<Response, 'on' | 'writableFinished'>,
  isStopping: () => Promise<boolean>,
): AbortSignal {
  const controller = new AbortController();
  response.on('close', () => {
    if (response.writableFinished) return;
    void isStopping()
      .then((stopping) => {
        if (stopping) controller.abort();
      })
      .catch(() => {
        // The job could not be read: the call finishes and is recorded.
      });
  });
  return controller.signal;
}

/**
 * For an answer whose cost the worker books: `listener` runs once if the reply is never written
 * (the worker hung up before or while it was sent), so the API books it instead. Registered after
 * the worker already left, it runs at once.
 */
export function highlightReplyDelivery(
  response: Pick<Response, 'on' | 'writableFinished'>,
): HighlightReplyDelivery {
  let isLost = false;
  let waiting: (() => void) | null = null;
  response.on('close', () => {
    if (response.writableFinished) return;
    isLost = true;
    waiting?.();
    waiting = null;
  });
  return {
    onUndelivered: (listener: () => void): void => {
      if (isLost) listener();
      else waiting = listener;
    },
  };
}
