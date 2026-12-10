import { Injectable, Logger } from '@nestjs/common';

import { RedisService } from '../../infrastructure/redis/redis.service';
import {
  USER_LINK_HOST_KEY_PREFIX,
  USER_LINK_HOST_MAX_READS,
  USER_LINK_HOST_MAX_WAIT_MS,
  USER_LINK_HOST_MIN_PAUSE_MS,
  USER_LINK_HOST_REDIS_TIMEOUT_MS,
  USER_LINK_HOST_WINDOW_MS,
} from '../constants/user-link-read.constants';
import type { HostReadWindow } from '../types/host-read.types';

/**
 * At most `USER_LINK_HOST_MAX_READS` reads of one site per window, across all replicas. A full
 * window is waited out when it ends soon; otherwise the caller is told the site is busy.
 * Redis down: this process still spaces its own reads, so a site is never hit without a limit.
 */
@Injectable()
export class HostReadLimiterService {
  private readonly logger = new Logger(HostReadLimiterService.name);
  private readonly localNextSlot = new Map<string, number>();

  constructor(private readonly redis: RedisService) {}

  /** Resolves true when `url`'s site may be read now, false when it stays full. */
  async takeTurn(url: string): Promise<boolean> {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./u, '');
    return this.waitForWindow(host, Date.now() + USER_LINK_HOST_MAX_WAIT_MS);
  }

  private async waitForWindow(host: string, deadline: number): Promise<boolean> {
    let window: HostReadWindow;
    try {
      window = await this.redis.countInWindowBounded(
        `${USER_LINK_HOST_KEY_PREFIX}${host}`,
        USER_LINK_HOST_WINDOW_MS,
        USER_LINK_HOST_REDIS_TIMEOUT_MS,
      );
    } catch (error) {
      this.logger.warn(
        `host-limit: Redis unavailable (${error instanceof Error ? error.name : 'unknown'})`,
      );
      return this.takeLocalTurn(host, deadline);
    }
    if (window.count <= USER_LINK_HOST_MAX_READS) {
      return true;
    }
    const pause = Math.max(window.resetInMs, USER_LINK_HOST_MIN_PAUSE_MS);
    if (Date.now() + pause > deadline) {
      this.logger.log(`host-limit: busy host=${host}`);
      return false;
    }
    await this.sleep(pause);
    return this.waitForWindow(host, deadline);
  }

  private async takeLocalTurn(host: string, deadline: number): Promise<boolean> {
    const now = Date.now();
    const startAt = Math.max(now, this.localNextSlot.get(host) ?? now);
    if (startAt > deadline) {
      return false;
    }
    this.localNextSlot.set(host, startAt + USER_LINK_HOST_WINDOW_MS / USER_LINK_HOST_MAX_READS);
    await this.sleep(startAt - now);
    return true;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }
}
