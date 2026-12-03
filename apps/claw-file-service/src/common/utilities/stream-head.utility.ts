import {
  CLAMAV_STREAM_SOURCE_CLOSED_ERROR_CODE,
  CLAMAV_TIMEOUT_ERROR_CODE,
} from '../constants/clamav.constants';
import { ClamavSocketError } from '../errors/clamav-socket.error';
import type { StreamHead, StreamHeadOptions } from '../types/clamav-stream.types';
import { streamAbortError } from './clamav-scanner.utility';

/**
 * Reads the first `wantBytes` of a body (or all of it when it is shorter) and hands back the whole body as one
 * iterable that starts with those same bytes: nothing is lost, and nothing past the head is read until the
 * iterable is. The head is a few KB; the rest is never held. A sender that sends nothing for `idleMs`, the
 * signal aborting, or the sender leaving ends the read with a `ClamavSocketError`.
 *
 * The body is never destroyed here: an early refusal still has to be written to the same connection.
 */
export async function readStreamHead(
  source: AsyncIterable<Buffer>,
  wantBytes: number,
  options: StreamHeadOptions,
): Promise<StreamHead> {
  const iterator = source[Symbol.asyncIterator]();
  const held: Buffer[] = [];
  let have = 0;
  let ended = false;
  while (have < wantBytes) {
    const step = await nextWithin(iterator, options);
    if (step.done === true) {
      ended = true;
      break;
    }
    held.push(step.value);
    have += step.value.length;
  }
  const head = Buffer.concat(held).subarray(0, wantBytes);

  async function* chunks(): AsyncGenerator<Buffer> {
    yield* held;
    while (!ended) {
      const step = await iterator.next().catch((): never => {
        throw new ClamavSocketError(CLAMAV_STREAM_SOURCE_CLOSED_ERROR_CODE, 'the sender left');
      });
      if (step.done === true) {
        return;
      }
      yield step.value;
    }
  }
  return { head, chunks: chunks() };
}

function nextWithin(
  iterator: AsyncIterator<Buffer>,
  options: StreamHeadOptions,
): Promise<IteratorResult<Buffer>> {
  return new Promise((resolve, reject) => {
    if (options.signal.aborted) {
      reject(streamAbortError(options.signal));
      return;
    }
    const done = (): void => {
      clearTimeout(timer);
      options.signal.removeEventListener('abort', onAbort);
    };
    const onAbort = (): void => {
      done();
      reject(streamAbortError(options.signal));
    };
    const timer = setTimeout(() => {
      done();
      reject(new ClamavSocketError(CLAMAV_TIMEOUT_ERROR_CODE, 'the sender stalled'));
    }, options.idleMs);
    options.signal.addEventListener('abort', onAbort, { once: true });
    iterator.next().then(
      (step) => {
        done();
        resolve(step);
      },
      () => {
        done();
        reject(new ClamavSocketError(CLAMAV_STREAM_SOURCE_CLOSED_ERROR_CODE, 'the sender left'));
      },
    );
  });
}
