import type { Readable } from 'node:stream';

/**
 * Reads the rest of a request body and throws it away, so a refusal that was decided before the body ended still
 * reaches a sender that is still writing (a connection closed over unread bytes is reset, and the reset
 * discards the answer). Never resolves with an error and never holds a byte: a sender that stops for `idleMs`, or
 * leaves, ends it (the request is destroyed). Start it before the response is written; do not await it.
 *
 * It iterates the body again (`for await`) rather than calling `resume()`: a body that was read through an async
 * iterator has a `readable` listener, and `resume()` does nothing then.
 */
export async function drainRequestBody(request: Readable, idleMs: number): Promise<void> {
  let idle: NodeJS.Timeout | undefined;
  const arm = (): void => {
    clearTimeout(idle);
    idle = setTimeout(() => request.destroy(), idleMs);
  };
  arm();
  try {
    for await (const piece of request) {
      void piece;
      arm();
    }
  } catch {
    // the sender left: nothing to read any more
  } finally {
    clearTimeout(idle);
  }
}
