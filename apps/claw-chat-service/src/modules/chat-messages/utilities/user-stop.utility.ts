import { isAbortedSignal } from './media-metadata.utility';
import { StreamCancellationService } from '../services/stream-cancellation.service';

/** True when `signal` was aborted by a user Stop, not replaced by a newer run on the same key. */
export function isUserStopSignal(signal: AbortSignal | undefined): boolean {
  return (
    signal !== undefined &&
    isAbortedSignal(signal) &&
    !StreamCancellationService.wasReplaced(signal)
  );
}
