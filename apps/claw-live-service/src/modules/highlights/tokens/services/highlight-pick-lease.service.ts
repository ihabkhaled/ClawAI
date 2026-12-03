import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';
import type Redis from 'ioredis';

import { LIVE_REDIS_CLIENT } from '../../../../infrastructure/redis/constants/redis.constants';
import { LIVE_LOCK_RELEASE_SCRIPT } from '../../../sessions/constants/live-session.constants';
import type { HighlightPickLeasePort } from '../../contracts/ports/highlight-pick-lease.port';
import {
  HIGHLIGHT_PICK_LEASE_KEY_PREFIX,
  HIGHLIGHT_PICK_LEASE_MAX_WAIT_MS,
  HIGHLIGHT_PICK_LEASE_POLL_MS,
  HIGHLIGHT_PICK_LEASE_TTL_MS,
} from '../constants/highlight-pick-lease.constants';

/**
 * HighlightPickLeasePort over Redis: one key per user, set with NX and a TTL, deleted only by the
 * token that set it. The TTL is the bound on a stuck holder; a wait is bounded and ends at an
 * aborted signal. Redis being unable to answer is a null, never a pass.
 */
@Injectable()
export class HighlightPickLeaseService implements HighlightPickLeasePort {
  private readonly logger = new Logger(HighlightPickLeaseService.name);

  constructor(@Inject(LIVE_REDIS_CLIENT) private readonly redis: Redis) {}

  async acquire(userId: string, signal: AbortSignal): Promise<(() => Promise<void>) | null> {
    const key = `${HIGHLIGHT_PICK_LEASE_KEY_PREFIX}${userId}`;
    const token = randomUUID();
    const giveUpAt = Date.now() + HIGHLIGHT_PICK_LEASE_MAX_WAIT_MS;
    try {
      for (;;) {
        if (signal.aborted) return null;
        const got = await this.redis.set(key, token, 'PX', HIGHLIGHT_PICK_LEASE_TTL_MS, 'NX');
        if (got === 'OK') return this.releaser(key, token);
        if (Date.now() >= giveUpAt) {
          this.logger.warn('a billed pick waited its whole turn and was not served');
          return null;
        }
        await new Promise((resolve) => setTimeout(resolve, HIGHLIGHT_PICK_LEASE_POLL_MS));
      }
    } catch (error: unknown) {
      this.logger.warn(
        `the pick lease store could not answer: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  private releaser(key: string, token: string): () => Promise<void> {
    let given = false;
    return async () => {
      if (given) return;
      given = true;
      try {
        await this.redis.eval(LIVE_LOCK_RELEASE_SCRIPT, 1, key, token);
      } catch {
        // The TTL gives the turn back.
        this.logger.warn('a pick lease could not be released; its TTL will');
      }
    };
  }
}
