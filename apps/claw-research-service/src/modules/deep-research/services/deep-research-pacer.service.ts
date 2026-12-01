import { Injectable } from '@nestjs/common';

/**
 * One queue for every job search of this process: searches never start closer
 * together than the admin's interval, and a rate limit pushes the next one back.
 * With N replicas, at most `maxConcurrentJobs` jobs run at once across them.
 */
@Injectable()
export class DeepResearchPacerService {
  private nextAt = 0;

  async wait(intervalMs: number): Promise<void> {
    const now = Date.now();
    const startAt = Math.max(now, this.nextAt);
    this.nextAt = startAt + intervalMs;
    if (startAt > now) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, startAt - now);
      });
    }
  }

  penalize(delayMs: number): void {
    this.nextAt = Math.max(this.nextAt, Date.now() + delayMs);
  }
}
