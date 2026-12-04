import type { ServerResponse } from 'node:http';

import { MediaLinkFailureCode } from '@claw/shared-types';

import { MediaLinkError } from '../errors/media-link.error';

/** Aborts when the caller hangs up before its answer: no work, and no charge, for nobody. */
export function signalWhenCallerLeaves(response: ServerResponse): AbortSignal {
  const controller = new AbortController();
  response.once('close', () => {
    if (!response.writableEnded) controller.abort();
  });
  return controller.signal;
}

/** `work`, or a rejection as soon as `signal` aborts: for a step that takes no signal itself. */
export function beforeAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stop = (): void => {
      reject(new MediaLinkError(MediaLinkFailureCode.TIMEOUT));
    };
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop, { once: true });
    void work.then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', stop);
    });
  });
}
