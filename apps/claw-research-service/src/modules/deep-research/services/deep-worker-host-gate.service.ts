import { Injectable, Optional } from '@nestjs/common';

import { sleepFor } from '../utilities/deep-job-sleep.utility';
import type { DeepHostRule, DeepHostState } from '../types/deep-research.types';

/**
 * Keeps the worker polite to each website, over every job it runs: at most `concurrency` pages of one host are read
 * at once and two reads of one host start at least `delayMs` apart. A page that has to wait is only delayed, never
 * dropped. One instance per process; the rule is passed per call, so a changed setting applies to the next page.
 */
@Injectable()
export class DeepWorkerHostGate {
  private readonly hosts = new Map<string, DeepHostState>();

  constructor(
    @Optional() private readonly now: () => number = Date.now,
    @Optional() private readonly sleep: (ms: number) => Promise<void> = sleepFor,
  ) {}

  async run<T>(host: string, rule: DeepHostRule, work: () => Promise<T>): Promise<T> {
    const state = this.stateOf(host);
    while (state.active >= Math.max(1, rule.concurrency)) {
      await new Promise<void>((resolve) => state.waiting.push(resolve));
    }
    state.active += 1;
    try {
      const startAt = Math.max(this.now(), state.nextStartAt);
      state.nextStartAt = startAt + Math.max(0, rule.delayMs);
      if (startAt > this.now()) {
        await this.sleep(startAt - this.now());
      }
      return await work();
    } finally {
      state.active -= 1;
      state.waiting.shift()?.();
      this.forgetIfIdle(host, state);
    }
  }

  /** How many hosts the gate is tracking right now (a leak check for tests and gauges). */
  get tracked(): number {
    return this.hosts.size;
  }

  private stateOf(host: string): DeepHostState {
    const known = this.hosts.get(host);
    if (known !== undefined) {
      return known;
    }
    const fresh: DeepHostState = { active: 0, nextStartAt: 0, waiting: [] };
    this.hosts.set(host, fresh);
    return fresh;
  }

  private forgetIfIdle(host: string, state: DeepHostState): void {
    if (state.active === 0 && state.waiting.length === 0 && state.nextStartAt <= this.now()) {
      this.hosts.delete(host);
    }
  }
}
