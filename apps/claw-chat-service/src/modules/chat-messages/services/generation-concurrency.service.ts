import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  GENERATION_CONCURRENCY_ACQUIRE_LUA,
  GENERATION_CONCURRENCY_KEY_PREFIX,
  GENERATION_CONCURRENCY_RELEASE_LUA,
  GENERATION_CONCURRENCY_SLOT_TTL_MS,
} from '../constants/generation-concurrency.constants';
import { type GenerationConcurrencySlot } from '../types/generation-concurrency.types';
import { resolveMaxConcurrentGenerationsPerUser } from '../utilities/generation-concurrency-limit.utility';

/**
 * The per-user concurrency cap on simultaneous AI generation calls
 * (docs/11-runbooks/pentest-findings-2026-12-05-local-dos-resilience.md §3). One Redis sorted-set slot
 * per in-flight call: `acquire` takes a slot or refuses, `release` gives it back. Keyed per user, not
 * per IP — chat-service's `AuthGuard` requires a signed-in session on every route this guards, so the
 * user id is the stable identity (an IP changes across a mobile connection; a user id does not).
 *
 * Fails OPEN on a Redis error: this is a resilience guard against resource exhaustion, not a money or
 * auth gate, and refusing every generation because Redis hiccuped would be a bigger outage than the
 * concurrency fan-out it exists to bound.
 */
@Injectable()
export class GenerationConcurrencyService {
  private readonly logger = new Logger(GenerationConcurrencyService.name);
  private readonly maxPerUser = resolveMaxConcurrentGenerationsPerUser();

  constructor(private readonly redis: RedisService) {}

  async acquire(userId: string): Promise<GenerationConcurrencySlot> {
    const slotId = randomUUID();
    try {
      const raw = await this.redis
        .getClient()
        .eval(
          GENERATION_CONCURRENCY_ACQUIRE_LUA,
          1,
          this.keyFor(userId),
          String(Date.now()),
          String(GENERATION_CONCURRENCY_SLOT_TTL_MS),
          String(this.maxPerUser),
          slotId,
        );
      const acquired = Array.isArray(raw) && Number(raw[0]) === 1;
      return { acquired, slotId };
    } catch (error) {
      this.logger.warn(
        `Generation concurrency check unavailable, allowing the call: userId=${userId} error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return { acquired: true, slotId };
    }
  }

  async release(userId: string, slotId: string): Promise<void> {
    try {
      await this.redis
        .getClient()
        .eval(GENERATION_CONCURRENCY_RELEASE_LUA, 1, this.keyFor(userId), slotId);
    } catch (error) {
      // The slot's own TTL (GENERATION_CONCURRENCY_SLOT_TTL_MS) reclaims it even if this fails.
      this.logger.warn(
        `Generation concurrency release failed, relying on the slot's TTL: userId=${userId} error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private keyFor(userId: string): string {
    return `${GENERATION_CONCURRENCY_KEY_PREFIX}${userId}`;
  }
}
