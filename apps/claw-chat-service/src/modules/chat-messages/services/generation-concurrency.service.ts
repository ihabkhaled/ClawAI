import { Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { randomUUID } from 'node:crypto';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import {
  GENERATION_CONCURRENCY_ACQUIRE_LUA,
  GENERATION_CONCURRENCY_KEY_PREFIX,
  GENERATION_CONCURRENCY_RELEASE_LUA,
} from '../constants/generation-concurrency.constants';
import { type GenerationConcurrencySlot } from '../types/generation-concurrency.types';

/**
 * The per-user concurrency cap on simultaneous AI generation calls
 * (docs/11-runbooks/dos-resilience-controls.md §3). One Redis sorted-set slot
 * per in-flight call: `acquire` takes a slot or refuses, `release` gives it back. Keyed per user, not
 * per IP — chat-service's `AuthGuard` requires a signed-in session on every route this guards, so the
 * user id is the stable identity (an IP changes across a mobile connection; a user id does not).
 *
 * Fails OPEN on a Redis error: this is a resilience guard against resource exhaustion, not a money or
 * auth gate, and refusing every generation because Redis hiccuped would be a bigger outage than the
 * concurrency fan-out it exists to bound.
 *
 * The cap and the slot TTL are registry settings (`chat.generationConcurrencyMaxPerUser`,
 * `chat.generationConcurrencySlotTtlMs`, rule 76) read on every acquire, so an admin change applies to the
 * next call with no restart. They are handed to the Lua script as ARGV[3] and ARGV[2], unchanged in shape.
 */
@Injectable()
export class GenerationConcurrencyService {
  private readonly logger = new Logger(GenerationConcurrencyService.name);

  constructor(
    private readonly redis: RedisService,
    private readonly settings: CachedSettingsReader,
  ) {}

  async acquire(userId: string): Promise<GenerationConcurrencySlot> {
    const slotId = randomUUID();
    const { generationConcurrencyMaxPerUser, generationConcurrencySlotTtlMs } =
      chatSettingsRegistry.settings;
    const maxPerUser = readChatSetting(this.settings, generationConcurrencyMaxPerUser);
    const slotTtlMs = readChatSetting(this.settings, generationConcurrencySlotTtlMs);
    try {
      const raw = await this.redis
        .getClient()
        .eval(
          GENERATION_CONCURRENCY_ACQUIRE_LUA,
          1,
          this.keyFor(userId),
          String(Date.now()),
          String(slotTtlMs),
          String(maxPerUser),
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
      // The slot's own TTL (chat.generationConcurrencySlotTtlMs) reclaims it even if this fails.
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
