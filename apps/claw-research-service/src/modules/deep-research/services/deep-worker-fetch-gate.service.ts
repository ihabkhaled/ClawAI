import { Injectable } from '@nestjs/common';

/**
 * Caps the pages the whole worker reads at once, over every job it runs. One instance per process; the
 * limit is passed per call, so a changed setting applies to the next page that asks.
 */
@Injectable()
export class DeepWorkerFetchGate {
  private inFlight = 0;
  private readonly waiting: Array<() => void> = [];

  async run<T>(limit: number, work: () => Promise<T>): Promise<T> {
    await this.enter(limit);
    try {
      return await work();
    } finally {
      this.inFlight -= 1;
      this.waiting.shift()?.();
    }
  }

  get active(): number {
    return this.inFlight;
  }

  private async enter(limit: number): Promise<void> {
    while (this.inFlight >= Math.max(1, limit)) {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
    this.inFlight += 1;
  }
}
