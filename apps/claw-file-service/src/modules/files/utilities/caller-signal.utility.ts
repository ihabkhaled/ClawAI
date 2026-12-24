import type { CallerResponse } from '../types/file-slot.types';

/** Aborts when the caller hangs up before the answer was written: nobody would receive the file. */
export function callerSignal(response: CallerResponse): AbortSignal {
  const controller = new AbortController();
  const check = (): void => {
    if (!response.writableFinished) {
      controller.abort();
    }
  };
  response.on('close', check);
  // Covers a caller that left before the listener was added.
  if (response.destroyed) {
    check();
  }
  return controller.signal;
}
