/**
 * Injectable scheduling boundary so {@link AutoActionExecutor} never calls
 * `setTimeout` directly. Nothing this module does is permanent — every real
 * action is paired with an undo that fires after a bounded window — and
 * tests need to assert that scheduling happened, and drive it, without
 * waiting on real wall-clock time (and without the flakiness of faking
 * global timers).
 */
export interface SchedulerHandle {
  cancel(): void;
}

export interface Scheduler {
  schedule(callback: () => void | Promise<void>, delayMs: number): SchedulerHandle;
}

/** Production default: a thin wrapper over `setTimeout`. */
export class TimeoutScheduler implements Scheduler {
  schedule(callback: () => void | Promise<void>, delayMs: number): SchedulerHandle {
    const handle = setTimeout(() => {
      void callback();
    }, delayMs);
    // Never let a scheduled undo keep the process alive on its own.
    handle.unref?.();
    return { cancel: () => clearTimeout(handle) };
  }
}
