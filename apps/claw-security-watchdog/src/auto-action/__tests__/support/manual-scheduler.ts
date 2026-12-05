import type { Scheduler, SchedulerHandle } from '../../undo-scheduler';

interface PendingTask {
  callback: () => void | Promise<void>;
  delayMs: number;
  cancelled: boolean;
}

/**
 * Test-only `Scheduler`: never touches real timers. Tests call
 * `runAllDue()`/`runAll()` to drive scheduled undo callbacks deterministically.
 */
export class ManualScheduler implements Scheduler {
  readonly tasks: PendingTask[] = [];

  schedule(callback: () => void | Promise<void>, delayMs: number): SchedulerHandle {
    const task: PendingTask = { callback, delayMs, cancelled: false };
    this.tasks.push(task);
    return { cancel: () => (task.cancelled = true) };
  }

  /** Runs every currently-scheduled, non-cancelled task once, in schedule order. */
  async runAll(): Promise<void> {
    const toRun = this.tasks.filter((task) => !task.cancelled);
    for (const task of toRun) {
      await task.callback();
    }
  }
}
