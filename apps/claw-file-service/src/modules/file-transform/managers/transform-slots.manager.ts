import { CachedSettingsReader } from '@claw/shared-settings';
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';

import { fileSettingsRegistry } from '../../tunable-settings/settings/file.settings';
import { TransformReason } from '../enums/transform-reason.enum';
import type { TransformPlace, TransformWaiter } from '../types/file-transform.types';

/**
 * How many requests run at once, in all and per user, and the line of those that wait for a place.
 *
 * First come, first served; a request whose user is at their own limit is passed over until one of theirs ends, so
 * it holds up nobody. How many may wait is bounded too, in all and per user. A waiting request is only its own small
 * JSON body: no file was read, no folder made and no daily slot taken yet. In memory, so all of it is per process.
 */
@Injectable()
export class TransformSlotsManager implements OnModuleDestroy {
  private readonly logger = new Logger(TransformSlotsManager.name);
  private readonly running = new Map<string, number>();
  /** In order of arrival. */
  private readonly waiting = new Set<TransformWaiter>();
  private total = 0;
  private isClosing = false;

  constructor(private readonly settings: CachedSettingsReader) {}

  /** Nobody is left waiting for a process that ends. */
  onModuleDestroy(): void {
    this.isClosing = true;
    for (const waiter of this.waiting) {
      waiter.end(TransformReason.SERVICE_FULL);
    }
  }

  /** A function that gives the place back (once), or why there was none: the wait was over, or the caller left. */
  async enter(userId: string, signal: AbortSignal): Promise<TransformPlace> {
    if (this.isClosing || signal.aborted) {
      return TransformReason.SERVICE_FULL;
    }
    // Raised limits first serve who is already there.
    this.admit();
    return this.canStart(userId) ? this.start(userId) : this.wait(userId, signal);
  }

  private async wait(userId: string, signal: AbortSignal): Promise<TransformPlace> {
    const { transformMaxWaiting, transformMaxWaitingPerUser, transformMaxWaitMs } =
      fileSettingsRegistry.settings;
    const mine = [...this.waiting].filter((waiter) => waiter.userId === userId).length;
    if (mine >= this.settings.get(transformMaxWaitingPerUser)) {
      return TransformReason.USER_FULL;
    }
    const maxWaitMs = this.settings.get(transformMaxWaitMs);
    if (maxWaitMs === 0 || this.waiting.size >= this.settings.get(transformMaxWaiting)) {
      return this.whyFull(userId);
    }
    this.logger.log(`wait: a request waits for a place, ${String(this.waiting.size)} before it`);
    const since = Date.now();
    const place = await new Promise<TransformPlace>((resolve) => {
      const giveUp = (): void => waiter.end(this.whyFull(userId));
      const timer = setTimeout(giveUp, maxWaitMs);
      const waiter: TransformWaiter = {
        userId,
        end: (answer) => {
          clearTimeout(timer);
          signal.removeEventListener('abort', giveUp);
          this.waiting.delete(waiter);
          resolve(answer);
        },
      };
      signal.addEventListener('abort', giveUp, { once: true });
      this.waiting.add(waiter);
    });
    const outcome = typeof place === 'function' ? 'a place' : `no place, ${place}`;
    this.logger.log(`wait: ${outcome} after ${String(Date.now() - since)}ms`);
    return place;
  }

  /** Starts everyone who can start now, in order of arrival. */
  private admit(): void {
    for (const waiter of this.waiting) {
      if (this.canStart(waiter.userId)) {
        waiter.end(this.start(waiter.userId));
      }
    }
  }

  private canStart(userId: string): boolean {
    const { transformMaxConcurrent } = fileSettingsRegistry.settings;
    return !this.isUserFull(userId) && this.total < this.settings.get(transformMaxConcurrent);
  }

  private isUserFull(userId: string): boolean {
    const { transformMaxConcurrentPerUser } = fileSettingsRegistry.settings;
    return (this.running.get(userId) ?? 0) >= this.settings.get(transformMaxConcurrentPerUser);
  }

  private whyFull(userId: string): TransformReason {
    return this.isUserFull(userId) ? TransformReason.USER_FULL : TransformReason.SERVICE_FULL;
  }

  /** How many conversions are running or waiting for a place; compose waits while this is above zero. */
  activeCount(): number {
    return this.total + this.waiting.size;
  }

  private start(userId: string): () => void {
    this.running.set(userId, (this.running.get(userId) ?? 0) + 1);
    this.total += 1;
    let hasLeft = false;
    return () => {
      if (!hasLeft) {
        hasLeft = true;
        this.leave(userId);
      }
    };
  }

  private leave(userId: string): void {
    this.total -= 1;
    const left = (this.running.get(userId) ?? 1) - 1;
    if (left === 0) {
      this.running.delete(userId);
    } else {
      this.running.set(userId, left);
    }
    this.admit();
  }
}
