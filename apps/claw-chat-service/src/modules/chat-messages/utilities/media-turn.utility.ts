import { trackBackgroundRun } from './background-run.utility';
import type { MediaFinalStepManager } from '../managers/media-final-step.manager';

/**
 * Runs an orchestrated turn under the thread's Stop key when the media step is wired. The turn is a
 * background run, so it is tracked: a restart tells the thread it was interrupted.
 */
export function runInMediaTurn<T>(
  manager: MediaFinalStepManager | undefined,
  threadId: string,
  work: () => Promise<T>,
): Promise<T> {
  return trackBackgroundRun(threadId, () =>
    manager === undefined ? work() : manager.runScoped(threadId, work),
  );
}
