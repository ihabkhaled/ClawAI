import type { ByteBudgetWaiter } from '../types/byte-budget.types';

/**
 * A budget of bytes: tasks that fit in what is left run together, the rest wait in arrival order
 * and start as earlier tasks finish (2026-11-29). It bounds how many whole files the service holds
 * in memory at once without refusing anything.
 *
 * - A task heavier than the whole budget is limited to it, so it runs alone and never waits forever.
 *   So is a task whose size is not a number: it cannot be weighed, so it counts as the heaviest.
 * - A task below `bypassBytes` is too small to count and never waits.
 * - Waiting is first come, first served: a large task is not starved by a stream of smaller ones.
 * - A task that throws gives its place back.
 * - Waiting has a limit (`maxWaitMs`): a place held by a task that never finishes must not stop every
 *   later file for ever, so a task that has waited that long starts anyway.
 * - Unless the budget is given a `refusal`: then that task is refused with it instead, and the limit
 *   is never passed. For work whose count must hold (a worker thread each).
 */
export class ByteBudget {
  private free: number;
  private readonly waiting: ByteBudgetWaiter[] = [];

  constructor(
    private readonly capacityBytes: number,
    private readonly bypassBytes: number,
    private readonly maxWaitMs: number,
    private readonly refusal?: () => Error,
  ) {
    this.free = capacityBytes;
  }

  /** How many tasks are waiting for a place right now. */
  get queued(): number {
    return this.waiting.length;
  }

  /** True when a task of this size would have to wait for a place right now. */
  wouldWait(bytes: number): boolean {
    return bytes >= this.bypassBytes && !this.canStartNow(this.weighed(bytes));
  }

  async run<T>(bytes: number, task: () => Promise<T>): Promise<T> {
    if (bytes < this.bypassBytes) {
      return task();
    }
    const weight = this.weighed(bytes);
    await this.acquire(weight);
    try {
      return await task();
    } finally {
      this.release(weight);
    }
  }

  /** A size that is not a number cannot be weighed, so it is treated as the heaviest file. */
  private weighed(bytes: number): number {
    return Number.isFinite(bytes)
      ? Math.min(Math.floor(bytes), this.capacityBytes)
      : this.capacityBytes;
  }

  private canStartNow(weight: number): boolean {
    return this.waiting.length === 0 && weight <= this.free;
  }

  private acquire(weight: number): Promise<void> {
    if (this.canStartNow(weight)) {
      this.free -= weight;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = this.waiting.indexOf(waiter);
        if (index >= 0) {
          this.waiting.splice(index, 1);
          this.expire(weight, resolve, reject);
          this.admit();
        }
      }, this.maxWaitMs);
      // A waiting upload must not keep the process alive on its own.
      timer.unref();
      const waiter: ByteBudgetWaiter = {
        weight,
        start: () => {
          clearTimeout(timer);
          resolve();
        },
      };
      this.waiting.push(waiter);
    });
  }

  /** A task that waited its whole limit: refused when the budget says so, else started anyway. */
  private expire(weight: number, start: () => void, reject: (error: Error) => void): void {
    if (this.refusal !== undefined) {
      reject(this.refusal());
      return;
    }
    this.free -= weight;
    start();
  }

  private release(weight: number): void {
    this.free += weight;
    this.admit();
  }

  /** Starts the waiting tasks, in order, for as long as the next one fits. */
  private admit(): void {
    let next = this.waiting[0];
    while (next !== undefined && next.weight <= this.free) {
      this.waiting.shift();
      this.free -= next.weight;
      next.start();
      next = this.waiting[0];
    }
  }
}
