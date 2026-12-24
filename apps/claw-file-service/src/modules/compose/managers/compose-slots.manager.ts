import { CachedSettingsReader } from '@claw/shared-settings';
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';

import { TransformReason } from '../../file-transform/enums/transform-reason.enum';
import type { TransformPlace } from '../../file-transform/types/file-transform.types';
import { fileComposeSettings } from '../settings/compose.settings';
import type { ComposeWaiter } from '../types/compose.types';

/**
 * How many renders run at once, in all and per user, and the line of those that wait. First come, first
 * served; a user at their own limit is passed over until one of theirs ends. A waiting render is only its
 * own small JSON body: no file was read and no folder made. In memory, so all of it is per process.
 */
@Injectable()
export class ComposeSlotsManager implements OnModuleDestroy {
  private readonly logger = new Logger(ComposeSlotsManager.name);
  private readonly running = new Map<string, number>();
  private readonly waiting = new Set<ComposeWaiter>();
  private total = 0;
  private isClosing = false;

  constructor(private readonly settings: CachedSettingsReader) {}

  onModuleDestroy(): void {
    this.isClosing = true;
    for (const waiter of this.waiting) {
      waiter.end(TransformReason.SERVICE_FULL);
    }
  }

  /** A function that gives the place back (once), or why there was none. */
  async enter(userId: string, signal: AbortSignal): Promise<TransformPlace> {
    if (this.isClosing || signal.aborted) {
      return TransformReason.SERVICE_FULL;
    }
    this.admit();
    return this.canStart(userId) ? this.start(userId) : this.wait(userId, signal);
  }

  private async wait(userId: string, signal: AbortSignal): Promise<TransformPlace> {
    const maxWaitMs = this.settings.get(fileComposeSettings.composeMaxWaitMs);
    if (
      maxWaitMs === 0 ||
      this.waiting.size >= this.settings.get(fileComposeSettings.composeMaxWaiting)
    ) {
      return this.whyFull(userId);
    }
    this.logger.log(`wait: a render waits for a place, ${String(this.waiting.size)} before it`);
    return new Promise<TransformPlace>((resolve) => {
      const giveUp = (): void => waiter.end(this.whyFull(userId));
      const timer = setTimeout(giveUp, maxWaitMs);
      const waiter: ComposeWaiter = {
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
  }

  private admit(): void {
    for (const waiter of this.waiting) {
      if (this.canStart(waiter.userId)) {
        waiter.end(this.start(waiter.userId));
      }
    }
  }

  private canStart(userId: string): boolean {
    return (
      !this.isUserFull(userId) &&
      this.total < this.settings.get(fileComposeSettings.composeMaxConcurrent)
    );
  }

  private isUserFull(userId: string): boolean {
    return (
      (this.running.get(userId) ?? 0) >=
      this.settings.get(fileComposeSettings.composeMaxConcurrentPerUser)
    );
  }

  private whyFull(userId: string): TransformReason {
    return this.isUserFull(userId) ? TransformReason.USER_FULL : TransformReason.SERVICE_FULL;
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
