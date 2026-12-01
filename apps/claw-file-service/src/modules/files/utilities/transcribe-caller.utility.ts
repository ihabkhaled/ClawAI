import {
  TRANSCRIBE_CALLER_TIMEOUT_MAX_MS,
  TRANSCRIBE_CALLER_TIMEOUT_MIN_MS,
  TRANSCRIBE_CALLER_TIMEOUT_PATTERN,
} from '../constants/transcription-deadline.constants';
import {
  type TranscribeChunkCaller,
  type TranscribeResponseSocket,
} from '../types/transcribe-chunk.types';

/** The caller's stated patience, or undefined when it is missing, malformed or out of bounds. */
export function parseCallerTimeoutMs(header: string | undefined): number | undefined {
  if (header === undefined || !TRANSCRIBE_CALLER_TIMEOUT_PATTERN.test(header)) {
    return undefined;
  }
  const value = Number(header);
  return value >= TRANSCRIBE_CALLER_TIMEOUT_MIN_MS && value <= TRANSCRIBE_CALLER_TIMEOUT_MAX_MS
    ? value
    : undefined;
}

/**
 * Who is waiting for a chunk, and whether it still is. A caller that hung up (a timeout, an abort,
 * a crash) can book nothing, so the walk starts no further paid call and the platform ledger takes
 * the request's costs. A response closed before it was written is that hang-up, whether it came
 * before the reply was ready or while it was being sent.
 */
export function watchTranscribeCaller(
  response: TranscribeResponseSocket,
  timeoutHeader: string | undefined,
): TranscribeChunkCaller {
  let isClosedEarly = false;
  let waiting: (() => void) | null = null;
  response.on('close', () => {
    if (response.writableFinished) {
      return;
    }
    isClosedEarly = true;
    waiting?.();
    waiting = null;
  });
  // `destroyed` covers a caller that left before the listener above was added.
  const hasLeft = (): boolean =>
    isClosedEarly || (response.destroyed && !response.writableFinished);
  const timeoutMs = parseCallerTimeoutMs(timeoutHeader);
  return {
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
    hasLeft,
    onUndelivered: (listener: () => void): void => {
      if (hasLeft()) {
        listener();
      } else {
        waiting = listener;
      }
    },
  };
}
