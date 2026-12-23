import type { JobQueueLimits } from '@claw/shared-convert';

import type { JobRelease, JobWaiter } from '../types/gate.types';

/**
 * A bounded slot counter with a bounded waiting line. The limits travel with each request, so a
 * changed setting applies to the next job without a restart.
 */
export class JobGate {
  private running = 0;
  private readonly waiting: JobWaiter[] = [];

  public get active(): number {
    return this.running;
  }

  public get queued(): number {
    return this.waiting.length;
  }

  /** A release function, or null when the worker is busy. */
  public async enter(limits: JobQueueLimits, signal: AbortSignal): Promise<JobRelease | null> {
    if (signal.aborted) {
      return null;
    }
    if (this.running < limits.concurrency) {
      this.running += 1;
      return this.releaser();
    }
    return this.waiting.length >= limits.queueMaxDepth
      ? null
      : this.wait(limits.queueWaitMs, signal);
  }

  private wait(waitMs: number, signal: AbortSignal): Promise<JobRelease | null> {
    return new Promise((resolve) => {
      const settle = (release: JobRelease | null): void => {
        clearTimeout(timer);
        signal.removeEventListener('abort', leave);
        resolve(release);
      };
      const waiter: JobWaiter = () => {
        settle(this.releaser());
      };
      const leave = (): void => {
        this.waiting.splice(this.waiting.indexOf(waiter), 1);
        settle(null);
      };
      const timer = setTimeout(leave, waitMs);
      signal.addEventListener('abort', leave, { once: true });
      this.waiting.push(waiter);
    });
  }

  private releaser(): JobRelease {
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      const next = this.waiting.shift();
      // The slot passes straight to the next in line, so `running` stays.
      if (next) {
        next();
        return;
      }
      this.running -= 1;
    };
  }
}
