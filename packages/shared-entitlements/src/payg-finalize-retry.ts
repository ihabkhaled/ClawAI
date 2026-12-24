import { Logger } from '@nestjs/common';

import {
  PAYG_FINALIZE_REPLAY_BATCH_SIZE,
  PAYG_FINALIZE_REPLAY_INTERVAL_MS,
  PAYG_FINALIZE_RETRY_BASE_DELAY_MS,
  PAYG_FINALIZE_RETRY_MAX_DELAY_MS,
  PAYG_FINALIZE_RETRY_MAX_PENDING,
} from './payg-finalize-retry.constants';
import type {
  PaygFinalizeAttempt,
  PaygFinalizeRetryOptions,
  PaygFinalizeStore,
  PaygPendingFinalize,
  PaygRetrySetting,
} from './payg-finalize-retry.types';

type Sender = (entry: PaygPendingFinalize) => Promise<PaygFinalizeAttempt>;

/**
 * Keeps a settle that did not reach auth-service and sends it again, with a growing wait, until
 * auth-service has booked it. One entry per reservation: a second settle for the same hold is
 * ignored, and auth-service books a hold once whatever number of times it is told.
 */
export class PaygFinalizeRetryQueue {
  private readonly logger = new Logger(PaygFinalizeRetryQueue.name);
  private readonly pending = new Map<string, PaygPendingFinalize>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly baseDelayMs: PaygRetrySetting;
  private readonly maxDelayMs: PaygRetrySetting;
  private readonly maxPending: PaygRetrySetting;
  private readonly replayIntervalMs: PaygRetrySetting;
  private readonly replayBatchSize: PaygRetrySetting;
  private readonly store: PaygFinalizeStore | undefined;
  private replayTimer: ReturnType<typeof setTimeout> | undefined;
  private replaying = false;
  private stopped = false;

  constructor(
    private readonly send: Sender,
    options: PaygFinalizeRetryOptions,
  ) {
    this.baseDelayMs = options.finalizeRetryBaseDelayMs ?? PAYG_FINALIZE_RETRY_BASE_DELAY_MS;
    this.maxDelayMs = options.finalizeRetryMaxDelayMs ?? PAYG_FINALIZE_RETRY_MAX_DELAY_MS;
    this.maxPending = options.finalizeRetryMaxPending ?? PAYG_FINALIZE_RETRY_MAX_PENDING;
    this.replayIntervalMs = options.finalizeReplayIntervalMs ?? PAYG_FINALIZE_REPLAY_INTERVAL_MS;
    this.replayBatchSize = options.finalizeReplayBatchSize ?? PAYG_FINALIZE_REPLAY_BATCH_SIZE;
    this.store = options.finalizeStore;
  }

  size(): number {
    return this.pending.size;
  }

  has(reservationId: string): boolean {
    return this.pending.has(reservationId);
  }

  async enqueue(entry: PaygPendingFinalize): Promise<void> {
    if (this.pending.has(entry.reservationId)) {
      return;
    }
    await this.save(entry);
    if (
      this.pending.size >=
      PaygFinalizeRetryQueue.read(this.maxPending, PAYG_FINALIZE_RETRY_MAX_PENDING)
    ) {
      this.logger.error(
        `finalize retry queue is full, settle for ${entry.reservationId} waits in the store only`,
      );
      return;
    }
    this.pending.set(entry.reservationId, entry);
    this.schedule(entry);
  }

  /** Takes up what a store kept from an earlier run. Call once at start. */
  async resume(): Promise<number> {
    if (this.store === undefined) {
      return 0;
    }
    let taken = 0;
    for (const entry of await this.store.loadPending()) {
      if (
        !this.pending.has(entry.reservationId) &&
        this.pending.size <
          PaygFinalizeRetryQueue.read(this.maxPending, PAYG_FINALIZE_RETRY_MAX_PENDING)
      ) {
        this.pending.set(entry.reservationId, entry);
        this.schedule(entry);
        taken += 1;
      }
    }
    return taken;
  }

  /**
   * Starts the sweep of the store for settles no process is retrying: ones that overflowed the memory queue, or
   * that another replica saved and lost. Bounded (a batch, oldest first), never overlapping itself, and stopped
   * by `stop()`. Without a store there is nothing to sweep.
   */
  startReplay(): void {
    if (this.store === undefined || this.replayTimer !== undefined) {
      return;
    }
    this.stopped = false;
    this.scheduleReplay();
  }

  /** One sweep: sends what is in the store and in nobody's memory; a booked or refused settle leaves the store. */
  async replayOnce(): Promise<number> {
    if (this.store === undefined || this.replaying) {
      return 0;
    }
    this.replaying = true;
    try {
      const batch = PaygFinalizeRetryQueue.read(
        this.replayBatchSize,
        PAYG_FINALIZE_REPLAY_BATCH_SIZE,
      );
      // Entries this process already retries come first in age order; ask for them too so they cannot hide the rest.
      const loaded = await this.store.loadPending(batch + this.pending.size);
      const waiting = loaded
        .filter((entry) => !this.pending.has(entry.reservationId))
        .slice(0, batch);
      for (const entry of waiting) {
        await this.replayEntry(entry);
      }
      return waiting.length;
    } finally {
      this.replaying = false;
    }
  }

  /** Stops every timer; what is pending stays in the store for the next run. */
  stop(): void {
    this.stopped = true;
    if (this.replayTimer !== undefined) {
      clearTimeout(this.replayTimer);
      this.replayTimer = undefined;
    }
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  private delayFor(attempts: number): number {
    const base = PaygFinalizeRetryQueue.read(this.baseDelayMs, PAYG_FINALIZE_RETRY_BASE_DELAY_MS);
    const longest = PaygFinalizeRetryQueue.read(this.maxDelayMs, PAYG_FINALIZE_RETRY_MAX_DELAY_MS);
    return Math.min(longest, base * 2 ** Math.max(0, attempts));
  }

  /** A setting that is unreadable or not a positive number falls back to the seeded default, never to 0 (a tight loop). */
  private static read(setting: PaygRetrySetting, seededDefault: number): number {
    const value = typeof setting === 'function' ? setting() : setting;
    return Number.isFinite(value) && value > 0 ? value : seededDefault;
  }

  private schedule(entry: PaygPendingFinalize): void {
    const timer = setTimeout(() => {
      void this.attempt(entry.reservationId);
    }, this.delayFor(entry.attempts));
    timer.unref();
    this.timers.set(entry.reservationId, timer);
  }

  private async attempt(reservationId: string): Promise<void> {
    this.timers.delete(reservationId);
    const entry = this.pending.get(reservationId);
    if (entry === undefined) {
      return;
    }
    const next: PaygPendingFinalize = { ...entry, attempts: entry.attempts + 1 };
    let result: PaygFinalizeAttempt;
    try {
      result = await this.send(next);
    } catch {
      result = 'RETRY';
    }
    if (result === 'RETRY') {
      this.pending.set(reservationId, next);
      this.schedule(next);
      return;
    }
    this.pending.delete(reservationId);
    if (result === 'REFUSED') {
      this.logger.error(`settle for ${reservationId} was refused by auth-service and is dropped`);
    }
    await this.drop(reservationId);
  }

  private scheduleReplay(): void {
    const wait = PaygFinalizeRetryQueue.read(
      this.replayIntervalMs,
      PAYG_FINALIZE_REPLAY_INTERVAL_MS,
    );
    this.replayTimer = setTimeout(() => {
      void this.replayOnce()
        .catch(() => {
          this.logger.warn(
            'the sweep of unconfirmed settles failed; it runs again at the next interval',
          );
        })
        .finally(() => {
          if (!this.stopped) {
            this.scheduleReplay();
          }
        });
    }, wait);
    this.replayTimer.unref();
  }

  private async replayEntry(entry: PaygPendingFinalize): Promise<void> {
    let result: PaygFinalizeAttempt;
    try {
      result = await this.send({ ...entry, attempts: entry.attempts + 1 });
    } catch {
      result = 'RETRY';
    }
    if (result === 'RETRY') {
      return;
    }
    if (result === 'REFUSED') {
      this.logger.error(
        `settle for ${entry.reservationId} was refused by auth-service and is dropped`,
      );
    }
    await this.drop(entry.reservationId);
  }

  private async save(entry: PaygPendingFinalize): Promise<void> {
    try {
      await this.store?.save(entry);
    } catch {
      this.logger.error(`settle for ${entry.reservationId} could not be saved to the store`);
    }
  }

  private async drop(reservationId: string): Promise<void> {
    try {
      await this.store?.remove(reservationId);
    } catch {
      this.logger.warn(`settle for ${reservationId} was booked but could not leave the store`);
    }
  }
}
