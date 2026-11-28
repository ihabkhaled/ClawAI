import { StreamCancellationService } from '../services/stream-cancellation.service';
import type { StopScope } from '../types/long-input.types';

/** True when a controller was aborted by a user Stop, not replaced by a newer run on the same key. */
function userStopped(controller: AbortController | undefined): boolean {
  return (
    controller !== undefined &&
    controller.signal.aborted &&
    !StreamCancellationService.wasReplaced(controller.signal)
  );
}

/**
 * Holds the Stop key for one piece of work (a reading of parts). A turn that already holds the key (an orchestrated
 * run under `MediaFinalStepManager.runScoped`) keeps it; otherwise this scope registers it and gives it back on close,
 * so `POST .../stream/:threadId/cancel` reaches the reading and answers `cancelled:true`.
 */
export function openStopScope(
  cancellation: StreamCancellationService | undefined,
  key: string,
): StopScope {
  if (cancellation === undefined || key.length === 0) {
    return { stopped: () => false, close: () => {} };
  }
  const held = cancellation.getController(key);
  const controller = held ?? cancellation.register(key);
  return {
    stopped: () => userStopped(controller),
    close: () => {
      if (held === undefined) {
        cancellation.release(key);
      }
    },
  };
}
