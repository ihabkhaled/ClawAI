import { Injectable } from '@nestjs/common';

/**
 * One at a time per key, and one run shared by concurrent callers. In memory: it serializes inside
 * one process, which is where the gateway runs (production has one live-service container; the
 * database constraints are what hold across processes).
 */
@Injectable()
export class HighlightKeyedQueueService {
  private readonly tails = new Map<string, Promise<unknown>>();
  private readonly shared = new Map<string, Promise<unknown>>();

  /** Runs `work` after every earlier call of the same key ended. */
  serialize<TResult>(key: string, work: () => Promise<TResult>): Promise<TResult> {
    const earlier = this.tails.get(key) ?? Promise.resolve();
    const run = earlier.then(work, work);
    const settled = (): void => {
      // The next call of this key waits for the end, not for the result.
    };
    const tail = run.then(settled, settled);
    this.tails.set(key, tail);
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return run;
  }

  /**
   * Joins the run of `key` that is in flight, else starts one. A paid call repeated while the first
   * is still waiting for its provider gets that answer instead of calling the provider again.
   */
  join<TResult>(key: string, work: () => Promise<TResult>): Promise<TResult> {
    const running = this.shared.get(key);
    if (running !== undefined) return running as Promise<TResult>;
    const run = work().finally(() => {
      this.shared.delete(key);
    });
    this.shared.set(key, run);
    return run;
  }
}
