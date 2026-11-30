import { Injectable } from '@nestjs/common';

import type { HighlightSweepLock } from '../types/highlight-sweep-lock.types';

/**
 * The lock of the highlight worker. Its only sweep is over its own work volume, which exists on one
 * host and is mounted by one worker container, so the process is the whole audience: the worker
 * needs no shared Redis.
 */
@Injectable()
export class HighlightLocalSweepLockService implements HighlightSweepLock {
  private readonly held = new Set<string>();

  acquire(key: string): Promise<(() => Promise<void>) | null> {
    if (this.held.has(key)) return Promise.resolve(null);
    this.held.add(key);
    return Promise.resolve(() => {
      this.held.delete(key);
      return Promise.resolve();
    });
  }
}
