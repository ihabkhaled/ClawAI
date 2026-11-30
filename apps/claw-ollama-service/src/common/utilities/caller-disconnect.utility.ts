import type { ServerResponse } from 'node:http';

/**
 * A signal that aborts when the caller goes away before it was answered: it stopped the request, or gave up.
 *
 * Watched on the RESPONSE. The request's own `close` fires as soon as its body has been read, which has already
 * happened by the time a handler runs, so a listener added there never hears the caller leave. A response closes
 * once either way; only one that closed unfinished was abandoned.
 */
export function callerDisconnectSignal(response: ServerResponse): AbortSignal {
  const controller = new AbortController();
  const abortIfUnanswered = (): void => {
    if (!response.writableEnded) {
      controller.abort();
    }
  };
  if (response.destroyed) {
    abortIfUnanswered();
  } else {
    response.once('close', abortIfUnanswered);
  }
  return controller.signal;
}
